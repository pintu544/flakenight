import {readFileSync} from 'node:fs';import {loadState,score,classify} from './runner.mjs';
const dir=process.argv[2]||'runs/local';const s=loadState(dir);let labels={};try{labels=JSON.parse(readFileSync('tests/labels.json','utf8'))}catch{}
console.log(`# Morning Report\nCycles: ${s.lastCycle}\nScore: ${JSON.stringify(score(s.stats,labels))}\n`+Object.entries(s.stats).map(([k,v])=>`- ${k}: ${JSON.stringify(v)} flaky=${classify(v)}`).join('\n')+'\nHonest failures: see cycles.jsonl\n');
