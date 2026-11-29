// Screenshots are shrunk in the browser before they are sent, so they upload fast and cost little to read.

export interface Shot {
  url: string; // for the little preview
  data: string; // base64, sent to PathFinder once
  mediaType: "image/jpeg";
}

/** Shrink a screenshot in the browser (longest side 1568px, JPEG) so it sends fast and costs little to read. */
export async function shrink(file: File): Promise<Shot> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff"; // transparent screenshots get a white background
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return { url, data: url.split(",")[1], mediaType: "image/jpeg" };
}
