const net = require('node:net');
const { join } = require('node:path');

const [mode, directory] = process.argv.slice(2);
if (!['inside', 'outside'].includes(mode) || !directory.startsWith('/')) {
  throw new Error('Expected inside/outside and the isolated socket directory');
}

function forward(local, remote) {
  return net.createServer((connection) => {
    const next = net.createConnection(remote);
    connection.on('error', () => next.destroy());
    next.on('error', () => connection.destroy());
    connection.pipe(next).pipe(connection);
  }).listen(local);
}

if (mode === 'inside') process.umask(0o000);

for (const [service, port] of [['web', 44170], ['api', 44171]]) {
  const socket = join(directory, `${service}.sock`);
  const loopback = { host: '127.0.0.1', port };
  forward(mode === 'inside' ? socket : loopback, mode === 'inside' ? loopback : socket);
}
