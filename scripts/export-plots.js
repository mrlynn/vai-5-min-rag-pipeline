#!/usr/bin/env node

/**
 * export-plots.js
 *
 * Exports movie plot summaries from MongoDB Atlas sample_mflix dataset
 * to JSONL format for use with the vai pipeline command.
 *
 * Usage:
 *   node scripts/export-plots.js > movie-data/movies.jsonl
 *
 * Environment:
 *   MONGODB_URI - Your MongoDB Atlas connection string
 *                 (or set via: vai config set mongodb-uri "...")
 */

const { MongoClient } = require('mongodb');

const uri = process.env.MONGODB_URI || 'your-connection-string';
const client = new MongoClient(uri);

async function run() {
  try {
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
  } finally {
    await client.close();
  }
}

run().catch(console.error);
