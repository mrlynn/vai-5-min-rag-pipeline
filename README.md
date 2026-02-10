# Semantic Movie Search with Vai and MongoDB Atlas

Build a two-stage retrieval system over 23,000+ movie plot summaries using [vai](https://www.npmjs.com/package/voyageai-cli) (Voyage AI CLI) and MongoDB Atlas Vector Search.

This is the companion repo for the tutorial: **[Build a Semantic Movie Search with Vai and MongoDB Atlas](https://medium.com/@mlynn)** (link to be updated after publishing).

## What You'll Build

A semantic search pipeline that lets you query movies by meaning:

```bash
vai query "a detective investigates murders in a dark city"
# Returns: Chinatown, Blade Runner, Se7en...

vai query "loneliness and isolation in a futuristic world"
# Returns: Her, Moon, Solaris...
```

Powered by Voyage AI embeddings + MongoDB Atlas Vector Search + two-stage reranking.

## Prerequisites

- Node.js 18+
- [Voyage AI API key](https://dash.voyageai.com/api-keys) (free tier: 200M tokens)
- [MongoDB Atlas cluster](https://www.mongodb.com/cloud/atlas/register) with sample data loaded (free tier works)

## Quick Start

```bash
# 1. Clone this repo
git clone https://github.com/mrlynn/vai-5-min-rag-pipeline.git
cd vai-5-min-rag-pipeline

# 2. Install dependencies
npm install
npm install -g voyageai-cli

# 3. Configure vai
vai config set api-key YOUR_VOYAGE_API_KEY
vai config set mongodb-uri "mongodb+srv://user:pass@cluster.mongodb.net/"
vai ping

# 4. Export movie plots from Atlas
mkdir -p movie-data
MONGODB_URI="mongodb+srv://user:pass@cluster.mongodb.net/" \
  node scripts/export-plots.js > movie-data/movies.jsonl

# 5. Run the full pipeline (chunk, embed, store, index)
vai pipeline ./movie-data --create-index --text-field text

# 6. Query with two-stage retrieval
vai query "films about the cost of ambition and the American dream"
```

## What's in This Repo

```
vai-5-min-rag-pipeline/
  scripts/
    export-plots.js    # Exports fullplot data from sample_mflix to JSONL
  .vai.json            # Vai project config (model, db, collection, chunking)
  package.json         # Node.js dependencies (mongodb driver)
  .gitignore
  LICENSE
  README.md
```

## The Pipeline

The `vai pipeline` command handles three stages automatically:

1. **Chunk** the exported JSONL into sentence-level chunks
2. **Embed** each chunk using `voyage-4-large` (Voyage AI's top embedding model)
3. **Store** the vectors in a new `movie_embeddings` collection in Atlas

The `--create-index` flag also creates an Atlas Vector Search index so you can query immediately.

## Key Commands

```bash
# Semantic query with reranking
vai query "romantic comedy set during wartime"

# Pre-filter by metadata
vai query "robots gaining consciousness" --filter '{"genres": "Sci-Fi"}'

# Asymmetric retrieval (cheaper queries, same quality)
vai query "time travel paradox" --model voyage-4-lite

# Cost estimate
vai estimate --docs 23K --queries 100K --doc-tokens 120 --query-tokens 15

# Benchmark model options
vai benchmark embed --models "voyage-4-large,voyage-4,voyage-4-lite" --rounds 5

# Launch visual playground
vai playground
```

## Asymmetric Retrieval

The Voyage 4 model family shares a single embedding space. Embed documents with `voyage-4-large` for maximum quality, then query with `voyage-4-lite` at a fraction of the cost:

```bash
vai estimate --docs 23K --queries 100K --doc-tokens 120 --query-tokens 15
# Asymmetric saves 72% over 12 months vs symmetric voyage-4-large
```

## Skip the Pipeline: Query Existing Embeddings

The sample_mflix dataset already includes Voyage AI embeddings in the `plot_embedding` field. To query those directly:

```bash
vai index create --db sample_mflix --collection movies --field plot_embedding --dimensions 1024
vai search --query "space exploration" --db sample_mflix --collection movies --field plot_embedding --limit 10
```

## About

Built by [Michael Lynn](https://mlynn.org). `vai` is an open-source community tool for exploring Voyage AI's embedding and reranking models with MongoDB Atlas Vector Search.

- **vai on npm:** [npmjs.com/package/voyageai-cli](https://www.npmjs.com/package/voyageai-cli)
- **vai on GitHub:** [github.com/mrlynn/voyageai-cli](https://github.com/mrlynn/voyageai-cli)

## License

MIT
