# Calibration

The current scikit-learn baseline fits a sigmoid calibrator on an explicitly held-out chronological slice. The label horizon is purged before the calibration boundary. Brier score and log loss are included in the holdout report. Reliability diagrams, calibration-in-the-large, and adaptive/periodic recalibration are not yet implemented.
