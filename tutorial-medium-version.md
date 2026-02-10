# Build a Semantic Movie Search with Vai and MongoDB Atlas

## From sample data to two-stage retrieval over 23,000 movie plots in under 10 minutes

You want semantic search over real data. Not toy examples, not lorem ipsum. Real documents with real text, queryable by meaning instead of keywords.

In this tutorial, we'll use [vai](https://www.npmjs.com/package/voyageai-cli) (an open-source CLI for Voyage AI + MongoDB Atlas) and the **sample_mflix** dataset that ships with every Atlas cluster. By the end, you'll have a working two-stage retrieval system over 23,000+ movie plot summaries, searchable with natural language queries like "films about artificial intelligence turning against humanity."

The full pipeline: export movie plots to files, chunk them, embed with Voyage AI, store the vectors back in Atlas, build a search index, and query with reranking.

All code and scripts for this tutorial are available in the companion repo: [github.com/mrlynn/vai-5-min-rag-pipeline](https://github.com/mrlynn/vai-5-min-rag-pipeline)

**What you'll need:**

- Node.js 18+
- A [Voyage AI API key](https://dash.voyageai.com/api-keys) (free tier gives you 200M tokens, more than enough)
- A MongoDB Atlas cluster with the **sample dataset loaded** ([free tier works](https://www.mongodb.com/cloud/atlas/register); load sample data from the Atlas UI under Database > `...` > Load Sample Dataset)

## Install and Configure

```bash
npm install -g voyageai-cli
```

Set your credentials. These persist in `~/.vai/config.json` with 600 file permissions:

```bash
vai config set api-key YOUR_VOYAGE_API_KEY
vai config set mongodb-uri "mongodb+srv://user:pass@cluster.mongodb.net/"
```

Verify both connections are working:

```bash
vai ping
```

You should see confirmation that both the Voyage AI API and MongoDB Atlas connections are active with response times.

If either connection fails, the output tells you which one and suggests next steps.

## Explore the Sample Data

Before we build anything, let's understand what we're working with. The `sample_mflix.movies` collection contains 23,000+ documents. Each movie has fields like `title`, `year`, `genres`, `cast`, `directors`, `plot` (a short summary), and `fullplot` (a longer description).

The `fullplot` field is what we want to embed. It contains enough text to capture the semantic meaning of each film, making it ideal for natural language search.

Fun fact: the sample_mflix dataset already includes a `plot_embedding_voyage_3_large` field with pre-computed Voyage AI embeddings. MongoDB chose Voyage AI for the official sample data. We'll create our own embeddings with the newer Voyage 4 models.

## Export Movie Plots for the Pipeline

The `vai pipeline` command works with files, so we need to export the movie plots from MongoDB. The companion repo includes an [export-plots.js](https://github.com/mrlynn/vai-5-min-rag-pipeline/blob/main/scripts/export-plots.js) script that pulls `fullplot` data into JSONL format:

```bash
mkdir -p movie-data
node scripts/export-plots.js > movie-data/movies.jsonl
```

This gives you a JSONL file with one movie per line, each containing the `fullplot` text and metadata. You should get roughly 23,000 entries.

> **Alternative approach:** If you want to skip the export step and work directly with the data already in Atlas, jump ahead to the "Query Existing Data Directly" section below.

## Initialize the Project

```bash
vai init
```

When prompted, configure it for the mflix dataset:

- **Model:** `voyage-4-large`
- **Database:** `sample_mflix`
- **Collection:** `movie_embeddings` (we'll create a new collection rather than modifying the original)
- **Field:** `embedding`
- **Dimensions:** `1024`
- **Chunking strategy:** `sentence` (movie plots are already short, sentence-level works well)
- **Chunk size:** `1024` (most plots fit in a single chunk)

Or set it all at once with `vai init -y` and edit the resulting `.vai.json` to match the config in the [companion repo](https://github.com/mrlynn/vai-5-min-rag-pipeline/blob/main/.vai.json).

## Run the Pipeline

Point `vai pipeline` at your exported data:

```bash
vai pipeline ./movie-data --create-index --text-field text
```

The `--text-field text` flag tells vai which JSON field contains the text to embed. The `--create-index` flag creates an Atlas Vector Search index automatically.

Watch it work through each stage: chunking 23,000+ entries, embedding them with voyage-4-large, and storing the vectors in your `movie_embeddings` collection. The embedding step is the longest part. At 25 documents per batch (the default), it takes a few minutes.

**Cost note:** roughly 2.8M tokens at $0.12/1M = about $0.34. The Voyage AI free tier covers this easily.

Wait a minute or two for the vector search index to become ready, then you're set to query.

## Query: Find Movies by Meaning

Now the fun part. Search for movies using natural language:

```bash
vai query "a detective investigates a series of murders in a dark city"
```

The vector search finds 20 candidates based on embedding similarity, then the reranker reorders them by semantic relevance. You'll see results like Chinatown and Blade Runner surface, with Chinatown ranking higher after reranking even though Blade Runner had a slightly higher raw vector score. That's two-stage retrieval doing its job.

Try some more queries:

```bash
# Thematic search
vai query "films about the cost of ambition and the American dream"

# Specific plot elements
vai query "a group of friends go on a road trip that changes their lives"

# Genre-crossing concepts
vai query "romantic comedy set during wartime"

# Abstract themes
vai query "loneliness and isolation in a futuristic world"
```

Each of these returns semantically relevant results that keyword search would miss entirely.

## Filter by Metadata

Since each document includes the original metadata (title, year, genres), you can pre-filter before vector search:

```bash
# Only search sci-fi movies
vai query "robots gaining consciousness" --filter '{"genres": "Sci-Fi"}'

# Only movies from the 1990s
vai query "heist gone wrong" --filter '{"year": {"$gte": 1990, "$lte": 1999}}'
```

Pre-filtering happens inside the `$vectorSearch` aggregation pipeline, so it's efficient: Atlas narrows the candidate set before computing vector similarity.

## Use Asymmetric Retrieval to Cut Query Costs

The Voyage 4 model family shares a single embedding space. This means you can embed documents with the high-quality model (`voyage-4-large`) and queries with the cheaper model (`voyage-4-lite`), and they'll work together seamlessly:

```bash
vai query "time travel paradox" --model voyage-4-lite
```

To see the actual savings for a movie search use case:

```bash
vai estimate --docs 23K --queries 100K --doc-tokens 120 --query-tokens 15
```

At 23K documents and 100K queries/month, asymmetric retrieval saves 72% over 12 months. The absolute numbers are small at this scale, but the percentage savings hold at any volume. At 10M queries/month, asymmetric retrieval saves hundreds of dollars.

## Query Existing Data Directly

If you'd rather skip the pipeline entirely and query the pre-existing `plot_embedding` data in sample_mflix, you can use `vai search` directly against the movies collection. You'll need a vector search index on the existing embedding field first:

```bash
vai index create \
  --db sample_mflix \
  --collection movies \
  --field plot_embedding \
  --dimensions 1024

vai search \
  --query "space exploration and first contact with aliens" \
  --db sample_mflix \
  --collection movies \
  --field plot_embedding \
  --limit 10
```

This bypasses the pipeline entirely and searches the embeddings that already ship with the sample data.

## Benchmark Your Model Choice

Not sure which model to use? Benchmark with your actual data:

```bash
# Compare embedding latency across the Voyage 4 family
vai benchmark embed \
  --models "voyage-4-large,voyage-4,voyage-4-lite" \
  --rounds 5 \
  --input "A young wizard discovers he has magical powers and must confront an evil sorcerer"

# Compare reranking models
vai benchmark rerank \
  --models "rerank-2.5,rerank-2.5-lite" \
  --query "revenge thriller" \
  --rounds 5

# Test whether quantized embeddings preserve ranking quality
vai benchmark quantization --models "voyage-4-large"

# Validate asymmetric retrieval quality
vai benchmark asymmetric
```

The benchmark results include p50/p95 latencies, token counts, and cost per million tokens.

## Explore Interactively

For a visual, hands-on experience, launch the playground:

```bash
vai playground
```

This opens a web UI at `http://localhost:3333` with tabs for embedding, similarity comparison, search with reranking, multimodal embeddings, benchmarking, and educational content.

## Recap

Here's the full flow from sample data to semantic search:

```bash
# 1. Install and configure
npm install -g voyageai-cli
vai config set api-key YOUR_KEY
vai config set mongodb-uri "mongodb+srv://..."

# 2. Load sample data in Atlas UI, then export plots
node scripts/export-plots.js > movie-data/movies.jsonl

# 3. Initialize project
vai init -y

# 4. Run the pipeline (chunk, embed, store, index)
vai pipeline ./movie-data --create-index --text-field text

# 5. Query with two-stage retrieval
vai query "a detective investigates murders in a dark city"

# 6. Try asymmetric retrieval for cheaper queries
vai query "time travel paradox" --model voyage-4-lite
```

From MongoDB's sample dataset to a working semantic movie search with reranking, in six steps.

## Next Steps

- **Explore all models:** `vai models --benchmarks` shows RTEB scores and pricing for every model
- **Learn the concepts:** `vai explain embeddings` covers how vector embeddings work (17 topics available)
- **Walk through the guided demo:** `vai demo` runs an interactive walkthrough of the full toolset
- **Try multimodal:** The playground's Multimodal tab handles image + text embeddings in the same vector space
- **Source code:** [github.com/mrlynn/voyageai-cli](https://github.com/mrlynn/voyageai-cli)

## About the Author

[Michael Lynn](https://mlynn.org) is a Principal Staff Developer Advocate at MongoDB. `vai` is an open-source community tool for exploring Voyage AI's embedding and reranking models with MongoDB Atlas Vector Search. Get it from [npm](https://www.npmjs.com/package/voyageai-cli) or [GitHub](https://github.com/mrlynn/voyageai-cli).

If you found this useful, follow me on [Medium](https://medium.com/@mlynn) and give this article a clap. Questions? Open an issue on the [vai repo](https://github.com/mrlynn/voyageai-cli/issues).

<!--
MEDIUM PUBLISHING NOTES (delete before publishing):

Suggested tags: Semantic Search, MongoDB, RAG, Artificial Intelligence, Embeddings

Header image: Consider a hero image showing a movie search interface or a
stylized vector/embedding visualization. You can generate one with DALL-E
or use a screenshot from the vai playground.

Subtitle field: "From sample data to two-stage retrieval over 23,000 movie
plots in under 10 minutes" (paste this into Medium's subtitle field)

Import: Paste this markdown directly into Medium's editor. Code blocks
will render correctly. Review the formatting after paste, especially
the bullet lists and blockquotes.

Read time: ~8 minutes (Medium optimal range is 7-10)

Publication: Consider submitting to "Towards Data Science", "Better Programming",
or "Level Up Coding" for broader reach.
-->
