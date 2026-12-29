import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);
const page = await readFile('dist/index.html');
createServer((request, response) => {
  if (!['/', '/index.html', '/takeout-ledger/', '/takeout-ledger/index.html'].includes(request.url)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page);
}).listen(port, host, () => console.log('Takeout Ledger at http://' + host + ':' + port + '/takeout-ledger/'));
