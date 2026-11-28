/* Recorte com SAM 2.1 tiny fora da tela principal (28/11).
   'enc' lê a foto inteira (a parte lenta) assim que a foto é tirada; 'dec' usa a caixa do produto quando a identificação chega (rápido).
   Rodar aqui dentro deixa a animação do scan livre. */
importScripts('ort.wasm.min.js');
const BASE = self.location.href.replace(/[^/]*$/, '');
ort.env.wasm.wasmPaths = BASE;
ort.env.wasm.numThreads = 1;
let SES = null, U2 = null;
function u2Load() { if (!U2) { U2 = ort.InferenceSession.create(BASE + 'u2netp.onnx', { executionProviders: ['wasm'] }); U2.catch(() => { U2 = null; }); } return U2; }
const EMB = new Map();
const M = [0.485, 0.456, 0.406], D = [0.229, 0.224, 0.225], N = 1024;

function load() {
  if (SES) return SES;
  const o = f => ({ executionProviders: ['wasm'], externalData: [{ path: f + '.onnx_data', data: BASE + 'sam2/' + f + '.onnx_data' }] });
  SES = (async () => {
    const e = await ort.InferenceSession.create(BASE + 'sam2/vision_encoder_uint8.onnx', o('vision_encoder_uint8'));
    const d = await ort.InferenceSession.create(BASE + 'sam2/prompt_encoder_mask_decoder_uint8.onnx', o('prompt_encoder_mask_decoder_uint8'));
    return { e, d };
  })();
  SES.catch(() => { SES = null; });
  return SES;
}

async function enc(key, buf) {
  const { e } = await load();
  const px = new Uint8ClampedArray(buf), t = new Float32Array(3 * N * N);
  for (let i = 0, p = 0; i < N * N; i++, p += 4) for (let c = 0; c < 3; c++) t[c * N * N + i] = (px[p + c] / 255 - M[c]) / D[c];
  const out = await e.run({ pixel_values: new ort.Tensor('float32', t, [1, 3, N, N]) });
  EMB.set(key, out);
  while (EMB.size > 2) EMB.delete(EMB.keys().next().value);
}

async function dec(key, bx) {
  const { d } = await load();
  const o = EMB.get(key);
  if (!o) throw new Error('sem leitura da foto');
  const r = await d.run({
    'image_embeddings.0': o['image_embeddings.0'], 'image_embeddings.1': o['image_embeddings.1'], 'image_embeddings.2': o['image_embeddings.2'],
    input_points: new ort.Tensor('float32', new Float32Array(0), [1, 1, 0, 2]),
    input_labels: new ort.Tensor('int64', new BigInt64Array(0), [1, 1, 0]),
    input_boxes: new ort.Tensor('float32', new Float32Array([bx[0] * N, bx[1] * N, bx[2] * N, bx[3] * N]), [1, 1, 4])
  });
  const sc = r.iou_scores.data; let bi = 0;
  for (let i = 1; i < sc.length; i++) if (sc[i] > sc[bi]) bi = i;
  const h = r.pred_masks.dims[3], w = r.pred_masks.dims[4];
  return { m: r.pred_masks.data.slice(bi * h * w, (bi + 1) * h * w), h, w };
}

onmessage = async ev => {
  const q = ev.data;
  try {
    if (q.t === 'u2') { const u = await u2Load(); const o = await u.run({ [u.inputNames[0]]: new ort.Tensor('float32', new Float32Array(q.inp), [1, 3, q.S, q.S]) }); const m = Float32Array.from(o[u.outputNames[0]].data); postMessage({ id: q.id, ok: 1, m }, [m.buffer]); }
    else if (q.t === 'load') { await load(); postMessage({ id: q.id, ok: 1 }); }
    else if (q.t === 'enc') { await enc(q.key, q.px); postMessage({ id: q.id, ok: 1 }); }
    else if (q.t === 'dec') { const r = await dec(q.key, q.bx); postMessage({ id: q.id, ok: 1, m: r.m, h: r.h, w: r.w }, [r.m.buffer]); }
  } catch (err) { postMessage({ id: q.id, err: String(err && err.message || err) }); }
};
