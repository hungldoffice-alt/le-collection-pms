import 'reflect-metadata';
import '../src/bigint';
import { readFileSync } from 'fs';
import { join } from 'path';
process.env.DATABASE_URL = readFileSync(join(__dirname, '.test-db-url'), 'utf8');
