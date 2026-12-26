import type { InferenceSession } from 'onnxruntime-web';

// https://huggingface.co/sroot/lgd-cards-gen3 (AGPL-3.0), pinned to a revision
const MODEL_URL =
	'https://huggingface.co/sroot/lgd-cards-gen3/resolve/b2e9e89cc0138a70fc3ac5661922f99b4e3ae135/model.onnx';
const MODEL_CACHE = 'card-model';

/** Side of the square image read by the model */
export const INPUT_SIZE = 640;

const MIN_CONFIDENCE = 0.4;
const MAX_OVERLAP = 0.5;

// Same order as the classes of the model: 10C, 10D, 10H, 10S, 2C...
const RANKS = [
	'10',
	'2',
	'3',
	'4',
	'5',
	'6',
	'7',
	'8',
	'9',
	'A',
	'J',
	'K',
	'Q'
];
const SUITS = ['C', 'D', 'H', 'S'];
const CODES = RANKS.flatMap((rank) => SUITS.map((suit) => rank + suit));

/** A card corner (rank + suit). Coordinates are in the 640x640 input */
export interface Pip {
	/** Rank + suit, e.g. "10H" */
	code: string;
	confidence: number;
	/** Center */
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Detection {
	pips: Array<Pip>;
	/** How much the image changed since the previous one (0-255) */
	motion: number;
	/** Milliseconds spent by the model */
	inferenceTime: number;
}

export type Backend = 'webgpu' | 'wasm';

export class CardDetector {
	private context: CanvasRenderingContext2D;
	private previousSample: Uint8Array | null = null;

	private constructor(
		private ort: typeof import('onnxruntime-web'),
		private session: InferenceSession,
		public readonly backend: Backend
	) {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = INPUT_SIZE;
		const context = canvas.getContext('2d', { willReadFrequently: true });
		if (!context) throw new Error('Canvas non disponibile');
		this.context = context;
	}

	/** Browser only. `onProgress` gets the downloaded fraction, from 0 to 1 */
	static async load(onProgress: (fraction: number) => void) {
		const [ort, model] = await Promise.all([
			import('onnxruntime-web/webgpu'),
			downloadModel(onProgress)
		]);

		// The runtime is too big to be committed with the build. It must be the
		// same version as the package
		ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;

		const backends: Array<Backend> = navigator.gpu
			? ['webgpu', 'wasm']
			: ['wasm'];
		let error: unknown;
		for (const backend of backends) {
			try {
				const session = await ort.InferenceSession.create(model, {
					executionProviders: [backend]
				});
				const detector = new CardDetector(ort, session, backend);
				// The first run is much slower, and it may fail on some GPUs
				await detector.run(new Float32Array(3 * INPUT_SIZE * INPUT_SIZE));
				return detector;
			} catch (e) {
				console.warn(`Card model failed on ${backend}`, e);
				error = e;
			}
		}
		throw error;
	}

	/** Reads the central square of the video */
	async detect(video: HTMLVideoElement): Promise<Detection> {
		const side = Math.min(video.videoWidth, video.videoHeight);
		this.context.drawImage(
			video,
			(video.videoWidth - side) / 2,
			(video.videoHeight - side) / 2,
			side,
			side,
			0,
			0,
			INPUT_SIZE,
			INPUT_SIZE
		);
		const { data } = this.context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);
		const motion = this.measureMotion(data);

		// From RGBA pixels to separate R, G and B planes
		const area = INPUT_SIZE * INPUT_SIZE;
		const input = new Float32Array(3 * area);
		for (let i = 0; i < area; i++) {
			input[i] = data[i * 4] / 255;
			input[i + area] = data[i * 4 + 1] / 255;
			input[i + 2 * area] = data[i * 4 + 2] / 255;
		}

		const start = performance.now();
		const { values, dims } = await this.run(input);
		const inferenceTime = performance.now() - start;

		return { pips: decodePips(values, dims), motion, inferenceTime };
	}

	release() {
		return this.session.release();
	}

	private async run(input: Float32Array) {
		const tensor = new this.ort.Tensor('float32', input, [
			1,
			3,
			INPUT_SIZE,
			INPUT_SIZE
		]);
		const results = await this.session.run({
			[this.session.inputNames[0]]: tensor
		});
		const output = results[this.session.outputNames[0]];
		return { values: output.data as Float32Array, dims: output.dims };
	}

	/** Compares the green channel on a coarse grid */
	private measureMotion(data: Uint8ClampedArray): number {
		const step = 20;
		const side = INPUT_SIZE / step;
		const sample = new Uint8Array(side * side);
		let difference = 0;
		for (let i = 0; i < sample.length; i++) {
			const x = (i % side) * step + step / 2;
			const y = Math.floor(i / side) * step + step / 2;
			sample[i] = data[(y * INPUT_SIZE + x) * 4 + 1];
			if (this.previousSample) {
				difference += Math.abs(sample[i] - this.previousSample[i]);
			}
		}
		this.previousSample = sample;
		return difference / sample.length;
	}
}

/** Kept in the browser cache: it's 38 MB */
async function downloadModel(
	onProgress: (fraction: number) => void
): Promise<Uint8Array> {
	// The cache may be missing or full: the model works anyway
	const cache = await self.caches?.open(MODEL_CACHE).catch(() => undefined);
	const cached = await cache?.match(MODEL_URL).catch(() => undefined);
	if (cached) return new Uint8Array(await cached.arrayBuffer());

	const response = await fetch(MODEL_URL);
	if (!response.ok || !response.body) {
		throw new Error(`Download del modello fallito (${response.status})`);
	}

	const total = Number(response.headers.get('content-length'));
	const chunks: Array<Uint8Array> = [];
	let received = 0;
	const reader = response.body.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		received += value.length;
		if (total) onProgress(Math.min(received / total, 1));
	}

	const model = new Uint8Array(received);
	let offset = 0;
	for (const chunk of chunks) {
		model.set(chunk, offset);
		offset += chunk.length;
	}

	await cache?.put(MODEL_URL, new Response(model)).catch(() => undefined);
	return model;
}

/**
 * The output has a column for each candidate: x, y, width, height, and then the
 * confidence for each card
 */
export function decodePips(
	values: Float32Array,
	dims: readonly number[]
): Array<Pip> {
	const [, rows, columns] = dims;
	if (dims.length !== 3 || rows !== 4 + CODES.length) {
		throw new Error(`Output del modello inatteso: ${dims.join('x')}`);
	}

	const candidates: Array<Pip> = [];
	for (let column = 0; column < columns; column++) {
		let best = 0;
		let confidence = 0;
		for (let i = 0; i < CODES.length; i++) {
			const value = values[(4 + i) * columns + column];
			if (value > confidence) {
				confidence = value;
				best = i;
			}
		}
		if (confidence < MIN_CONFIDENCE) continue;
		candidates.push({
			code: CODES[best],
			confidence,
			x: values[column],
			y: values[columns + column],
			width: values[2 * columns + column],
			height: values[3 * columns + column]
		});
	}

	// The same corner is found many times: only the best one is kept
	candidates.sort((a, b) => b.confidence - a.confidence);
	const pips: Array<Pip> = [];
	for (const candidate of candidates) {
		if (pips.every((pip) => overlap(pip, candidate) < MAX_OVERLAP)) {
			pips.push(candidate);
		}
	}
	return pips;
}

/** Shared area / total area */
function overlap(a: Pip, b: Pip): number {
	const width =
		Math.min(a.x + a.width / 2, b.x + b.width / 2) -
		Math.max(a.x - a.width / 2, b.x - b.width / 2);
	const height =
		Math.min(a.y + a.height / 2, b.y + b.height / 2) -
		Math.max(a.y - a.height / 2, b.y - b.height / 2);
	if (width <= 0 || height <= 0) return 0;
	const shared = width * height;
	return shared / (a.width * a.height + b.width * b.height - shared);
}
