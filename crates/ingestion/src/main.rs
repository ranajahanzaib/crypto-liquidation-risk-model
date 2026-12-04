use anyhow::{Context, Result, bail};
use chrono::{NaiveDate, Utc};
use clap::{Parser, Subcommand};
use futures_util::{StreamExt, stream};
use reqwest::{Client, StatusCode, header};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{fs, io::AsyncWriteExt};

const HF_REPO: &str =
    "https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir/resolve/main/";
const HF_TREE: &str =
    "https://huggingface.co/api/datasets/Hydromancer/hyperliquid-reservoir/tree/main/";

#[derive(Parser)]
#[command(
    name = "liquidation-ingest",
    about = "Resumable public Reservoir dataset ingestion"
)]
struct Args {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    Plan(Profile),
    Ingest(Profile),
    Validate,
}

#[derive(clap::Args, Clone)]
struct Profile {
    #[arg(long)]
    start: String,
    #[arg(long)]
    end: String,
    #[arg(long, num_args=1.., default_values_t=["BTC".to_owned(), "ETH".to_owned(), "SOL".to_owned(), "HYPE".to_owned()])]
    markets: Vec<String>,
    #[arg(long)]
    include_fills: bool,
    #[arg(long, default_value_t = 4)]
    concurrency: usize,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct RemoteFile {
    path: String,
    size: u64,
    oid: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Debug, Serialize)]
struct FileRecord {
    source_path: String,
    local_path: String,
    source_oid: String,
    expected_bytes: u64,
    sha256: String,
    status: String,
}

fn parse_range(start: &str, end: &str) -> Result<Vec<NaiveDate>> {
    let start = NaiveDate::parse_from_str(start, "%Y-%m-%d").context("start must be YYYY-MM-DD")?;
    let end = NaiveDate::parse_from_str(end, "%Y-%m-%d").context("end must be YYYY-MM-DD")?;
    if end < start {
        bail!("end must be on or after start");
    }
    let days = (end - start).num_days();
    if days > 3660 {
        bail!("date range exceeds the 10-year safety limit");
    }
    Ok((0..=days)
        .map(|offset| start + chrono::Duration::days(offset))
        .collect())
}

async fn discover(client: &Client, profile: &Profile) -> Result<Vec<RemoteFile>> {
    let dates = parse_range(&profile.start, &profile.end)?;
    let day_names: Vec<String> = dates
        .iter()
        .map(|d| d.format("%Y-%m-%d").to_string())
        .collect();
    let months: Vec<String> = dates
        .iter()
        .map(|d| d.format("%Y-%m").to_string())
        .collect();
    let mut specs = vec!["candles_1m/", "liquidations/", "orderbooks_perps/"];
    if profile.include_fills {
        specs.push("fills_perp/hyperliquid/");
    }
    let mut files = Vec::new();
    for folder in specs {
        let url = format!("{HF_TREE}{folder}?recursive=true&expand=false");
        let response = client.get(url).send().await?.error_for_status()?;
        let listed: Vec<RemoteFile> = response
            .json()
            .await
            .context("decode dataset file listing")?;
        files.extend(listed.into_iter().filter(|file| {
            file.kind == "file"
                && file.path.ends_with(".parquet")
                && if folder == "liquidations/" {
                    months.iter().any(|month| {
                        file.path
                            .ends_with(&format!("liquidations_{month}.parquet"))
                    })
                } else {
                    day_names.iter().any(|day| {
                        let prefix = if folder == "fills_perp/hyperliquid/" {
                            "fills_perp_hyperliquid"
                        } else {
                            folder
                                .trim_end_matches('/')
                                .rsplit('/')
                                .next()
                                .unwrap_or_default()
                        };
                        file.path.ends_with(&format!("{prefix}_{day}.parquet"))
                    })
                }
        }));
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files.dedup_by(|a, b| a.path == b.path);
    Ok(files)
}

fn local_file(remote: &RemoteFile) -> Result<PathBuf> {
    let parts: Vec<&str> = remote.path.split('/').collect();
    let (folder, filename) = match parts.as_slice() {
        [folder, filename] => (*folder, *filename),
        ["fills_perp", venue, filename] => (*venue, *filename),
        _ => bail!("unsupported source partition path: {}", remote.path),
    };
    let path = if remote.path.starts_with("fills_perp/") {
        PathBuf::from("data/raw")
            .join("fills_perp")
            .join(folder)
            .join(filename)
    } else {
        PathBuf::from("data/raw").join(folder).join(filename)
    };
    Ok(path)
}

fn sha256_file(path: &Path) -> Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut buffer = [0u8; 1024 * 1024];
    loop {
        let read = std::io::Read::read(&mut file, &mut buffer)?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
    }
    Ok(hex::encode(hash.finalize()))
}

async fn download_one(
    client: Client,
    remote: RemoteFile,
    previous_hash: Option<String>,
) -> Result<FileRecord> {
    let path = local_file(&remote)?;
    fs::create_dir_all(path.parent().context("local path has no parent")?).await?;
    if fs::metadata(&path).await.map(|m| m.len()).ok() == Some(remote.size) {
        let hash = tokio::task::spawn_blocking({
            let p = path.clone();
            move || sha256_file(&p)
        })
        .await??;
        if previous_hash
            .as_deref()
            .is_none_or(|expected| expected == hash)
        {
            return Ok(FileRecord {
                source_path: remote.path,
                local_path: path.display().to_string(),
                source_oid: remote.oid,
                expected_bytes: remote.size,
                sha256: hash,
                status: "cached".into(),
            });
        }
        let stamp = Utc::now().timestamp_millis();
        let quarantine = path.with_file_name(format!(
            "{}.corrupt.{stamp}",
            path.file_name().unwrap().to_string_lossy()
        ));
        fs::rename(&path, quarantine).await?;
    }
    let partial = path.with_extension("parquet.partial");
    let mut last_error = String::new();
    for attempt in 0..5 {
        let offset = fs::metadata(&partial)
            .await
            .map(|m| m.len())
            .unwrap_or(0)
            .min(remote.size);
        let mut request = client.get(format!("{HF_REPO}{}?download=true", remote.path));
        if offset > 0 {
            request = request.header(header::RANGE, format!("bytes={offset}-"));
        }
        match request.send().await {
            Ok(response) if response.status().is_success() => {
                let resume = offset > 0 && response.status() == StatusCode::PARTIAL_CONTENT;
                let mut file = if resume {
                    fs::OpenOptions::new().append(true).open(&partial).await?
                } else {
                    fs::File::create(&partial).await?
                };
                let mut body = response.bytes_stream();
                let mut write_error = None;
                while let Some(chunk) = body.next().await {
                    match chunk {
                        Ok(bytes) => {
                            if let Err(error) = file.write_all(&bytes).await {
                                write_error = Some(error.to_string());
                                break;
                            }
                        }
                        Err(error) => {
                            write_error = Some(error.to_string());
                            break;
                        }
                    }
                }
                file.flush().await?;
                if let Some(error) = write_error {
                    last_error = error;
                } else {
                    drop(file);
                    let actual = fs::metadata(&partial).await?.len();
                    if actual != remote.size {
                        last_error = format!("incomplete file: {actual} of {} bytes", remote.size);
                    } else {
                        let hash = tokio::task::spawn_blocking({
                            let p = partial.clone();
                            move || sha256_file(&p)
                        })
                        .await??;
                        fs::rename(&partial, &path).await?;
                        return Ok(FileRecord {
                            source_path: remote.path,
                            local_path: path.display().to_string(),
                            source_oid: remote.oid,
                            expected_bytes: remote.size,
                            sha256: hash,
                            status: "downloaded".into(),
                        });
                    }
                }
            }
            Ok(response) => last_error = format!("HTTP {}", response.status()),
            Err(error) => last_error = error.to_string(),
        }
        if attempt < 4 {
            tokio::time::sleep(Duration::from_secs(1 << attempt)).await;
        }
    }
    bail!("{} after 5 attempts: {last_error}", remote.path)
}

#[tokio::main]
async fn main() -> Result<()> {
    match Args::parse().command {
        Command::Validate => {
            let status = tokio::process::Command::new("uv")
                .args(["run", "liquidation", "validate"])
                .status()
                .await?;
            if !status.success() {
                bail!("Python Parquet validation command failed with {status}");
            }
        }
        Command::Plan(profile) => run_profile(profile, false).await?,
        Command::Ingest(profile) => run_profile(profile, true).await?,
    }
    Ok(())
}

async fn run_profile(profile: Profile, ingest: bool) -> Result<()> {
    if !(1..=16).contains(&profile.concurrency) {
        bail!("--concurrency must be between 1 and 16");
    }
    parse_range(&profile.start, &profile.end)?;
    let client = Client::builder()
        .user_agent("LiquidationIntelligence/0.2")
        .timeout(Duration::from_secs(300))
        .build()?;
    let files = discover(&client, &profile).await?;
    if files.is_empty() {
        bail!("the public dataset has no Parquet partitions for the selected date range");
    }
    let bytes: u64 = files.iter().map(|f| f.size).sum();
    if !ingest {
        println!(
            "{}",
            serde_json::to_string_pretty(
                &serde_json::json!({"source":"Hydromancer/hyperliquid-reservoir","license":"CC-BY-4.0","dates":[profile.start,profile.end],"markets_requested":profile.markets,"files":files.len(),"estimated_bytes":bytes,"fills_included":profile.include_fills,"manifest_preview":files})
            )?
        );
        return Ok(());
    }
    let previous_hashes = previous_manifest_hashes().await;
    let results: Vec<Result<FileRecord>> = stream::iter(files.clone().into_iter().map(|file| {
        let hash = previous_hashes.get(&file.path).cloned();
        download_one(client.clone(), file, hash)
    }))
    .buffer_unordered(profile.concurrency)
    .collect()
    .await;
    let mut records = Vec::new();
    for result in results {
        let record = result?;
        eprintln!(
            "{}",
            serde_json::json!({"event":"partition_complete","path":record.source_path,"status":record.status,"bytes":record.expected_bytes})
        );
        records.push(record);
    }
    records.sort_by(|a, b| a.source_path.cmp(&b.source_path));
    let manifest = serde_json::json!({"dataset":"Hydromancer/hyperliquid-reservoir","license":"CC-BY-4.0","start":profile.start,"end":profile.end,"markets_requested":profile.markets,"fills_included":profile.include_fills,"ingested_at_utc":Utc::now().to_rfc3339(),"files":records});
    let path = Path::new("data/manifests/ingestion.json");
    fs::create_dir_all(path.parent().unwrap()).await?;
    fs::write(path, serde_json::to_vec_pretty(&manifest)?).await?;
    println!(
        "{}",
        serde_json::to_string_pretty(
            &serde_json::json!({"manifest":path,"files":files.len(),"estimated_bytes":bytes,"validation":"run `cargo run -p ingestion -- validate`"})
        )?
    );
    Ok(())
}

async fn previous_manifest_hashes() -> HashMap<String, String> {
    let path = Path::new("data/manifests/ingestion.json");
    let Ok(text) = fs::read_to_string(path).await else {
        return HashMap::new();
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
        return HashMap::new();
    };
    value
        .get("files")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let source = row
                .get("source_path")
                .or_else(|| row.get("path"))?
                .as_str()?
                .to_owned();
            let hash = row.get("sha256")?.as_str()?.to_owned();
            Some((source, hash))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inclusive_date_range_is_calendar_correct() {
        let days = parse_range("2024-02-28", "2024-03-01").unwrap();
        assert_eq!(days.len(), 3);
        assert_eq!(days[1].to_string(), "2024-02-29");
    }

    #[test]
    fn reversed_range_is_rejected() {
        assert!(parse_range("2026-11-18", "2026-11-17").is_err());
    }
}
