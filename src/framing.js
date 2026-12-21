const LINE_MAX = 16 * 1024 * 1024;

export const encode = (msg) => `${JSON.stringify(msg)}\n`;

// push returns false once a single line outgrows maxLine, so the caller can drop the connection.
export function createLineParser(onMessage, { onInvalid = () => {}, maxLine = LINE_MAX } = {}) {
  let buf = '';
  return {
    push(chunk) {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          onInvalid(line);
          continue;
        }
        onMessage(msg);
      }
      return buf.length <= maxLine;
    },
  };
}
