| Model    | Parameters (M) | Accuracy (%) | Notes                      |
| -------- | -------------: | -----------: | -------------------------- |
| Baseline |             12 |         71.4 | no augmentation            |
| Wide_v2  |           48.5 |        78.92 | uses 50% more data & mixup |
| Small    |            3.2 |         -0.5 | regression vs. #2          |
| Ensemble |                |         81.0 | "best", but slow           |
