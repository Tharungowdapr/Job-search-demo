.PHONY: dev test lint db-check

dev:
	npm start

test:
	npm test

lint:
	npm run lint

db-check:
	node --input-type=module -e "import {openDatabase} from './db/database.mjs'; const db=await openDatabase(); console.log('Database ready:',db.dialect); await db.close();"
