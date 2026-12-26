import { drawCentralSquare, type Area } from './cardDetector';

/** Milliseconds between two checks for movement */
const CHECK_INTERVAL = 60;

/** Milliseconds between the start of two readings */
const READING_INTERVAL = {
	awake: 80,
	/** The top card is known. It must be shorter than FORGET_AFTER (tracker) */
	resting: 3000
};

// Readings of a still pile, after which it's left alone
const MIN_STILL_READINGS = 3;
const MAX_STILL_READINGS = 15;

/** Average difference between two images (0-255), above which it's movement */
const MOTION_THRESHOLD = 3;

/**
 * The same, on a single card. It's higher, because a trembling phone (around 4)
 * doesn't blur the card. A strong blur may lead to a wrong card instead
 */
const CARD_MOTION_THRESHOLD = 8;

/** Side of the tiny image used to detect movement */
const SAMPLE_SIZE = 32;

/** What has changed between two images */
export class Motion {
	readonly average: number;
	readonly isMoving: boolean;

	constructor(private differences: Uint8Array) {
		this.average = this.getAverage({ left: 0, top: 0, right: 1, bottom: 1 });
		this.isMoving = this.average > MOTION_THRESHOLD;
	}

	/** A card may be still, while a hand is moving near it */
	isMovingIn(area: Area): boolean {
		return this.getAverage(area) > CARD_MOTION_THRESHOLD;
	}

	private getAverage(area: Area): number {
		const start = (value: number) =>
			Math.max(Math.floor(value * SAMPLE_SIZE), 0);
		const end = (value: number) =>
			Math.min(Math.ceil(value * SAMPLE_SIZE), SAMPLE_SIZE);

		let sum = 0;
		let count = 0;
		for (let y = start(area.top); y < end(area.bottom); y++) {
			for (let x = start(area.left); x < end(area.right); x++) {
				sum += this.differences[y * SAMPLE_SIZE + x];
				count++;
			}
		}
		return count > 0 ? sum / count : 0;
	}
}

/**
 * Decides when the model must run: all the time while something moves, and very
 * seldom once the pile is still and its top card is known. Detecting movement is
 * almost free instead.
 */
export class ReadingSchedule {
	motion = new Motion(new Uint8Array(SAMPLE_SIZE * SAMPLE_SIZE));
	/** When the last movement was seen */
	lastMotion = performance.now();

	private context: CanvasRenderingContext2D;
	private previousSample: Uint8ClampedArray | null = null;
	private lastCheck = 0;
	private lastReading = -Infinity;
	private stillReadings = 0;
	private isResting = false;
	private isWatching = false;

	constructor(private video: HTMLVideoElement) {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = SAMPLE_SIZE;
		const context = canvas.getContext('2d', { willReadFrequently: true });
		if (!context) throw new Error('Canvas non disponibile');
		this.context = context;
	}

	/** Looks for movement until `stop` is called, also while the model runs */
	async watch() {
		this.isWatching = true;
		while (this.isWatching) {
			const now = await new Promise(requestAnimationFrame);
			if (now - this.lastCheck < CHECK_INTERVAL) continue;
			if (this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) continue;
			this.lastCheck = now;
			this.checkMotion(now);
		}
	}

	stop() {
		this.isWatching = false;
	}

	/** To be called at every frame: `true` if it's time to read the pile */
	isReadingDue(now: number): boolean {
		const interval = READING_INTERVAL[this.isResting ? 'resting' : 'awake'];
		if (now - this.lastReading < interval) return false;
		this.lastReading = now;
		return true;
	}

	/** To be called after every reading */
	update(isSettled: boolean) {
		if (this.motion.isMoving) return;
		this.stillReadings++;
		this.isResting =
			this.stillReadings >=
			(isSettled ? MIN_STILL_READINGS : MAX_STILL_READINGS);
	}

	private checkMotion(now: number) {
		drawCentralSquare(this.context, this.video, SAMPLE_SIZE);
		const { data } = this.context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

		const previous = this.previousSample;
		this.previousSample = data;
		if (!previous) return;

		// Green only: it's enough
		const differences = new Uint8Array(SAMPLE_SIZE * SAMPLE_SIZE);
		for (let i = 0; i < differences.length; i++) {
			differences[i] = Math.abs(data[i * 4 + 1] - previous[i * 4 + 1]);
		}
		this.motion = new Motion(differences);

		if (this.motion.isMoving) {
			this.lastMotion = now;
			this.stillReadings = 0;
			this.isResting = false;
		}
	}
}
