const fence = /^ {0,3}(\x60{3,}|~{3,})(.*)$/;

/** Give OCR tables their own block and wrap rows left by a slice boundary. */
export function normalizeKnowledgeTables(content: string): string {
  const result: string[] = [];
  let marker = "";
  let htmlTable = false;

  for (const line of content.split(/\r?\n/)) {
    const boundary = fence.exec(line);
    if (boundary && !htmlTable) {
      const [, run, tail] = boundary;
      if (!marker) marker = run;
      else if (run[0] === marker[0] && run.length >= marker.length && !tail.trim()) marker = "";
      result.push(line);
      continue;
    }
    if (marker) {
      result.push(line);
      continue;
    }

    let body = line;
    if (!htmlTable) {
      const tag = /<\/?(?:table|thead|tbody|tfoot|tr|td|th)\b[^>]*>/i.exec(line);
      if (!tag) {
        result.push(line);
        continue;
      }
      const prefix = line.slice(0, tag.index).trimEnd();
      if (prefix) result.push(prefix);
      result.push("");
      body = line.slice(tag.index);
      if (!/^<table\b/i.test(body)) {
        const opening = /^<\/(?:td|th)>/i.test(body) ? "<tr><td>" : "";
        body = "<table>" + opening + body;
      }
      htmlTable = true;
    }
    const close = /<\/table\s*>/i.exec(body);
    if (close) {
      const end = close.index + close[0].length;
      result.push(body.slice(0, end), "");
      if (body.slice(end).trim()) result.push(body.slice(end));
      htmlTable = false;
    } else if (body.trim()) {
      result.push(body);
    }
  }
  if (htmlTable) result.push("</table>", "");
  return result.join("\n");
}
