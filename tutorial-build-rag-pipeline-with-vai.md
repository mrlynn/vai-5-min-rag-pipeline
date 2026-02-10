# Build a Semantic Movie Search with Vai and MongoDB Atlas

You want semantic search over real data. Not toy examples, not lorem ipsum. Real documents with real text, queryable by meaning instead of keywords.

In this tutorial, we'll use `vai` (an open-source CLI for Voyage AI + MongoDB Atlas) and the **sample_mflix** dataset that ships with every Atlas cluster. By the end, you'll have a working two-stage retrieval system over 23,000+ movie plot summaries, searchable with natural language queries like "films about artificial intelligence turning against humanity."

The full pipeline: export movie plots to files, chunk them, embed with Voyage AI, store the vectors back in Atlas, build a search index, and query with reranking. Total hands-on time: about 10 minutes.

**Prerequisites:**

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

You should see something like:

```
Connected to Voyage AI API (145ms)
Endpoint    https://api.voyageai.com/v1
Model       voyage-4-lite
Dimensions  1024
Tokens      4

Connected to MongoDB Atlas (235ms)
Cluster     cluster0.abc123.mongodb.net
```

If either connection fails, the output tells you which one and suggests next steps.

## Explore the Sample Data

Before we build anything, let's understand what we're working with. The `sample_mflix.movies` collection contains 23,000+ documents. Each movie has fields like `title`, `year`, `genres`, `cast`, `directors`, `plot` (a short summary), and `fullplot` (a longer description).

Here's what a typical document looks like (simplified):

```json
{
  "title": "The Matrix",
  "year": 1999,
  "genres": ["Action", "Sci-Fi"],
  "cast": ["Keanu Reeves", "Laurence Fishburne", "Carrie-Anne Moss"],
  "directors": ["Lana Wachowski", "Lilly Wachowski"],
  "plot": "A computer hacker learns from mysterious rebels about the true nature of his reality and his role in the war against its controllers.",
  "fullplot": "Thomas A. Anderson is a man living two lives. By day he is an average computer programmer and by night a hacker known as Neo...",
  "imdb": { "rating": 8.7, "votes": 1791000 },
  "rated": "R"
}
```

The `fullplot` field is what we want to embed. It contains enough text to capture the semantic meaning of each film, making it ideal for natural language search.

Fun fact: the sample_mflix dataset already includes a `plot_embedding_voyage_3_large` field with pre-computed Voyage AI embeddings. MongoDB chose Voyage AI for the official sample data. We'll create our own embeddings with the newer Voyage 4 models.

## Export Movie Plots for the Pipeline

The `vai pipeline` command works with files, so we need to export the movie plots from MongoDB. Create a quick script to pull `fullplot` data into JSONL format:

```bash
mkdir -p movie-data
```

Create a file called `export-plots.js`:

```javascript
const { MongoClient } = require('mongodb');

const uri = process.env.MONGODB_URI || 'your-connection-string';
const client = new MongoClient(uri);

async function run() {
  await client.connect();
  const movies = client.db('sample_mflix').collection('movies');

  const cursor = movies.find(
    { fullplot: { $exists: true, $ne: '' } },
    { projection: { title: 1, fullplot: 1, year: 1, genres: 1 } }
  );

  let count = 0;
  for await (const doc of cursor) {
    const line = JSON.stringify({
      text: doc.fullplot,
      title: doc.title,
      year: doc.year,
      genres: doc.genres
    });
    process.stdout.write(line + '\n');
    count++;
  }
  console.error(`Exported ${count} movies`);
  await client.close();
}

run();
```

```bash
node export-plots.js > movie-data/movies.jsonl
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

Or set it all at once:

```bash
vai init -y
```

Then edit `.vai.json` to match:

```json
{
  "model": "voyage-4-large",
  "db": "sample_mflix",
  "collection": "movie_embeddings",
  "field": "embedding",
  "inputType": "document",
  "dimensions": 1024,
  "index": "vector_index",
  "chunk": {
    "strategy": "sentence",
    "size": 1024,
    "overlap": 0
  }
}
```

## Run the Pipeline

Point `vai pipeline` at your exported data:

```bash
vai pipeline ./movie-data --create-index --text-field text
```

The `--text-field text` flag tells vai which JSON field contains the text to embed. The `--create-index` flag creates an Atlas Vector Search index automatically.

Watch it work through each stage:

```
🚀 Pipeline: chunk → embed → store
  Files: 1 | Strategy: sentence | Model: voyage-4-large
  Target: sample_mflix.movie_embeddings (field: embedding)

Step 1/3 — Chunking
  ✓ movie-data/movies.jsonl → 23,530 chunks

Step 2/3 — Embedding
  ✓ Embedded 23,530 chunks (2,847,000 tokens)

Step 3/3 — Storing
  ✓ Inserted 23,530 documents

Pipeline complete
Files       1
Chunks      23,530
Tokens      2,847,000
Stored      23,530 docs → sample_mflix.movie_embeddings
```

The embedding step is the longest part. At 25 documents per batch (the default), it takes a few minutes for 23K movies. You can speed it up with `--batch-size 50` or `--batch-size 100`.

> **Cost note:** 2.8M tokens at $0.12/1M = roughly $0.34. The Voyage AI free tier covers this easily.

Wait a minute or two for the vector search index to become ready, then you're set to query.

## Query: Find Movies by Meaning

Now the fun part. Search for movies using natural language:

```bash
vai query "a detective investigates a series of murders in a dark city"
```

```
Query        "a detective investigates a series of murders in a dark city"
Search       20 candidates from sample_mflix.movie_embeddings
Rerank       Top 5 via rerank-2.5-lite
Model        voyage-4-large

#1  0.934  vs:0.887  rr:0.934
    A private detective is hired to expose an adulterer, and ends
    up getting drawn into a web of deceit, corruption and murder...
    title: Chinatown
    year: 1974

#2  0.891  vs:0.902  rr:0.891
    In the futuristic year of 2019, Los Angeles has become a dark
    and depressing metropolis. Rick Deckard is an ex-cop who is
    a "Blade Runner"...
    title: Blade Runner
    year: 1982

#3  0.876  vs:0.845  rr:0.876
    ...
```

Notice what happened: the vector search found 20 candidates based on embedding similarity, then the reranker reordered them by semantic relevance. Chinatown ranked higher after reranking even though Blade Runner had a slightly higher raw vector score. That's two-stage retrieval doing its job.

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
# Documents were embedded with voyage-4-large
# Query with voyage-4-lite for the same results at a fraction of the cost
vai query "time travel paradox" --model voyage-4-lite
```

To see the actual savings for a movie search use case:

```bash
vai estimate --docs 23K --queries 100K --doc-tokens 120 --query-tokens 15
```

```
Strategy Comparison:

  ★ Asymmetric: voyage-4-large docs + voyage-4-lite queries
    Doc embedding:  $0.33 (one-time)
    Query cost:     $0.03/mo
    12-mo total:    $0.69

  Symmetric: voyage-4-large
    Doc embedding:  $0.33 (one-time)
    Query cost:     $0.18/mo
    12-mo total:    $2.49

Asymmetric retrieval saves $1.80 (72%) over 12 months
```

At this scale the absolute numbers are small, but the percentage savings hold at any volume. At 10M queries/month, asymmetric retrieval saves hundreds of dollars.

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

# Test whether quantized embeddings (int8, binary) preserve ranking quality
vai benchmark quantization --models "voyage-4-large"

# Validate asymmetric retrieval quality
vai benchmark asymmetric
```

The benchmark results include p50/p95 latencies, token counts, and cost per million tokens, giving you everything you need to make an informed model choice.

## Explore Interactively

For a visual, hands-on experience, launch the playground:

```bash
vai playground
```

This opens a web UI at `http://localhost:3333` with tabs for embedding, similarity comparison, search with reranking, multimodal embeddings, benchmarking, and educational content. It's useful for experimentation before committing to a pipeline configuration.

## Recap

Here's the full flow from sample data to semantic search:

```bash
# 1. Install and configure
npm install -g voyageai-cli
vai config set api-key YOUR_KEY
vai config set mongodb-uri "mongodb+srv://..."

# 2. Load sample data in Atlas UI, then export plots
node export-plots.js > movie-data/movies.jsonl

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
- **Go deeper:** The full CLI reference is at [github.com/mrlynn/voyageai-cli](https://github.com/mrlynn/voyageai-cli)

*`vai` is an open-source community tool built by [Michael Lynn](https://mlynn.org). Get it from [npm](https://www.npmjs.com/package/voyageai-cli) or [GitHub](https://github.com/mrlynn/voyageai-cli).*
