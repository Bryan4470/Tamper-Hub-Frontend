---
name: summarize-predictions
description: Count prediction rows and card types in a saved CSV or gzip CSV.
---

Find the prediction CSV the user requested using the directory and text tools. If several files match, ask for the run or filename. Invoke the skill script `summarize.py` with the CSV's absolute path as its only argument. Report the source path, number of rows, and counts by card type. Missing card types are counted separately. Describe these as row counts.
