// Minimal HTTP health server for Hugging Face Spaces (keeps port 7860 open).
import http from 'node:http';

const port = Number(process.env.PORT || 10000);
const started = Date.now();

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`ok uptime=${Math.round((Date.now() - started) / 1000)}s\n`);
});

server.listen(port, '0.0.0.0', () => {
  console.log(`[health] listening on 0.0.0.0:${port}`);
});
