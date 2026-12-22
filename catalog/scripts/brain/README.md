# Building the map of television

Four files in `public/` come from here: `brain.*.bin` (where every show sits), `brain-facts.*.json`
(episode counts, season ratings, makers), `tags.*.json` (what each show is like) and `brain-manifest.json`.
They change only when you rerun this.

```
export BRAIN_DATA=/some/empty/folder      # about 3 GB of downloads
pip install numpy scipy onnxruntime 'tokenizers<0.23'
python3 tvm.py && python3 pool.py         # synopses from TVmaze, then the 28,732 shows worth placing
python3 emb.py && python3 imdb.py         # what each synopsis means; crew and episode ratings
python3 amz.py && python3 map.py          # who loved what together, then the map itself
python3 tags.py                           # 25 tags for every show, learned from tags.txt
```

Put these in `BRAIN_DATA` first:

| File | From |
|---|---|
| `title.ratings`, `title.episode`, `title.crew`, `title.principals`, `name.basics` (`.tsv.gz`) | datasets.imdbws.com |
| `meta.jsonl`, `ratings0.csv` | Amazon Reviews 2023, Movies and TV (McAuley Lab, UCSD): item metadata and ratings |
| `bge.onnx`, `tokenizer.json` | BAAI/bge-small-en-v1.5 on Hugging Face, ONNX export |

IMDb and the Amazon reviews are offered for personal, non-commercial and research use. This is a personal app.
Only the finished vectors are committed: no reviewer, rating or review text is.

**Changing a tag.** Edit `tags.txt`, run `tags.py`. It prints how well the tags carry over to shows it has not seen.

**Checking it helps.** `map.py` also writes a second map to `$BRAIN_DATA/heldout`, built without 2,500 viewers.
`node scripts/eval-brain.mjs $BRAIN_DATA/heldout` hides one show each of those viewers loved and reports where
the app's own ranker puts it. Add `--src <old checkout>/src` to compare two versions.
