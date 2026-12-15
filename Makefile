.PHONY: dev test lint db-check worker-once

dev:
	npm start

test:
	npm test

lint:
	npm run lint

db-check:
	node --input-type=module -e "import {openDatabase} from './db/database.mjs'; const db=await openDatabase(); console.log('Database ready:',db.dialect); await db.close();"

worker-once:
	node worker/run_once.mjs
