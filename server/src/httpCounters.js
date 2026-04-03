let activeConnections = 0;
let totalBytesIn = 0;
let totalBytesOut = 0;

function middleware(req, res, next) {
  const sock = req.socket;
  const startIn = sock && typeof sock.bytesRead === 'number' ? sock.bytesRead : 0;
  const startOut = sock && typeof sock.bytesWritten === 'number' ? sock.bytesWritten : 0;

  activeConnections += 1;

  let recorded = false;
  const onEnd = () => {
    if (recorded) return;
    recorded = true;
    activeConnections = Math.max(0, activeConnections - 1);
    try {
      const endIn = sock && typeof sock.bytesRead === 'number' ? sock.bytesRead : startIn;
      const endOut = sock && typeof sock.bytesWritten === 'number' ? sock.bytesWritten : startOut;
      totalBytesIn += Math.max(0, endIn - startIn);
      totalBytesOut += Math.max(0, endOut - startOut);
    } catch {
      /* ignore */
    }
  };

  res.once('finish', onEnd);
  res.once('close', onEnd);

  next();
}

function snapshot() {
  return {
    activeConnections,
    totalBytesIn,
    totalBytesOut,
  };
}

module.exports = { middleware, snapshot };
