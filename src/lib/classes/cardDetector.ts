import type { InferenceSession } from 'onnxruntime-web';

// https://huggingface.co/sroot/lgd-cards-gen3 (AGPL-3.0), pinned to a revision
const MODEL_URL =
	'https://huggingface.co/sroot/lgd-cards-gen3/resolve/b2e9e89cc0138a70fc3ac5661922f99b4e3ae135/model.onnx';
const MODEL_CACHE = 'card-model';

/**
 * Side of the square image read by the model, a multiple of 32. The model was
 * trained at 640, but 320 is a quarter of the work and it reads as well, as long
 * as the card is at least half of the image: see PileFinder
 */
const INPUT_SIZE = 320;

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

/** Part of the central square of the video. All values are from 0 to 1 */
export interface Region {
	x: number;
	y: number;
	size: number;
}

/**
 * A card corner (rank + suit). Coordinates are in the central square of the
 * video, from 0 to 1
 */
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

/** Values are from 0 to 1, like the ones of Pip */
export interface Area {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface Detection {
	pips: Array<Pip>;
	/** Milliseconds spent by the model */
	inferenceTime: number;
	/** Milliseconds spent by the whole reading */
	totalTime: number;
}

/**
 * Builds of the runtime:
 * - `jspi` uses the GPU. It needs a recent browser: on iPhone, iOS 27
 * - `webgpu` uses the GPU too, but on iPhone the page crashes after some seconds.
 *   Probably because of Asyncify: Safari needs GBs of memory to compile its code
 *   https://github.com/microsoft/onnxruntime/pull/33563
 * - `wasm` never uses the GPU: it works everywhere, but it's much slower
 */
export type Backend = 'jspi' | 'webgpu' | 'wasm';

export class CardDetector {
	private context: CanvasRenderingContext2D;
	// Reused by all readings: it's 1 MB, and phones are slow to free the old ones
	private input = new Float32Array(3 * INPUT_SIZE * INPUT_SIZE);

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

	/**
	 * Browser only. If the preferred build isn't available or it fails, `wasm` is
	 * used: never `webgpu`, because it may crash.
	 * `onProgress` gets the downloaded fraction, from 0 to 1
	 */
	static async load(
		preferred: Backend,
		onProgress: (fraction: number) => void
	): Promise<CardDetector> {
		const model = await downloadModel(onProgress);

		if (preferred !== 'wasm') {
			try {
				return await CardDetector.create(preferred, model);
			} catch (e) {
				console.warn(`Card model failed on ${preferred}`, e);
			}
		}
		return CardDetector.create('wasm', model);
	}

	private static async create(backend: Backend, model: Uint8Array) {
		const ort = await importRuntime(backend);

		// The runtime is too big to be committed with the build. It must be the
		// same version as the package
		ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;

		const session = await ort.InferenceSession.create(model, {
			executionProviders: [backend === 'wasm' ? 'wasm' : 'webgpu'],
			// With fixed sizes many steps are computed only once, here
			freeDimensionOverrides: {
				batch: 1,
				height: INPUT_SIZE,
				width: INPUT_SIZE
			}
		});
		const detector = new CardDetector(ort, session, backend);
		// The first run is much slower, and it may fail on some GPUs
		await detector.run();
		return detector;
	}

	/** Reads a part of the central square of the video */
	async detect(video: HTMLVideoElement, region: Region): Promise<Detection> {
		const totalStart = performance.now();
		drawCentralSquare(this.context, video, INPUT_SIZE, region);
		const { data } = this.context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);

		// From RGBA pixels to separate R, G and B planes
		const area = INPUT_SIZE * INPUT_SIZE;
		const { input } = this;
		for (let i = 0; i < area; i++) {
			input[i] = data[i * 4] / 255;
			input[i + area] = data[i * 4 + 1] / 255;
			input[i + 2 * area] = data[i * 4 + 2] / 255;
		}

		const start = performance.now();
		const { values, dims } = await this.run();
		const inferenceTime = performance.now() - start;

		const scale = region.size / INPUT_SIZE;
		const pips = decodePips(values, dims).map((pip) => ({
			...pip,
			x: region.x + pip.x * scale,
			y: region.y + pip.y * scale,
			width: pip.width * scale,
			height: pip.height * scale
		}));
		return { pips, inferenceTime, totalTime: performance.now() - totalStart };
	}

	release() {
		return this.session.release();
	}

	private async run() {
		const { session } = this;
		const tensor = new this.ort.Tensor('float32', this.input, [
			1,
			3,
			INPUT_SIZE,
			INPUT_SIZE
		]);
		const results = await session.run({ [session.inputNames[0]]: tensor });
		const output = results[session.outputNames[0]];
		return { values: output.data as Float32Array, dims: output.dims };
	}
}

function importRuntime(backend: Backend) {
	switch (backend) {
		case 'jspi':
			return import('onnxruntime-web/jspi');
		case 'webgpu':
			return import('onnxruntime-web/webgpu');
		case 'wasm':
			return import('onnxruntime-web/wasm');
	}
}

/**
 * Draws the central square of the video, or a part of it, on a canvas with the
 * given side
 */
export function drawCentralSquare(
	context: CanvasRenderingContext2D,
	video: HTMLVideoElement,
	size: number,
	region: Region = { x: 0, y: 0, size: 1 }
) {
	const { videoWidth, videoHeight } = video;
	const side = Math.min(videoWidth, videoHeight);
	context.drawImage(
		video,
		(videoWidth - side) / 2 + region.x * side,
		(videoHeight - side) / 2 + region.y * side,
		region.size * side,
		region.size * side,
		0,
		0,
		size,
		size
	);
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
 * confidence for each card. Coordinates are in the model input
 */
function decodePips(values: Float32Array, dims: readonly number[]): Array<Pip> {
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

/** The smallest area that contains all the corners */
export function getArea(pips: Array<Pip>): Area {
	return {
		left: Math.min(...pips.map((pip) => pip.x - pip.width / 2)),
		top: Math.min(...pips.map((pip) => pip.y - pip.height / 2)),
		right: Math.max(...pips.map((pip) => pip.x + pip.width / 2)),
		bottom: Math.max(...pips.map((pip) => pip.y + pip.height / 2))
	};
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
