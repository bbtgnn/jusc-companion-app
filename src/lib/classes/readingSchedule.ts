import { drawCentralSquare } from './cardDetector';

/** Milliseconds between two checks for movement */
const CHECK_INTERVAL = 60;

/** Milliseconds between two readings */
const READING_INTERVAL = {
	/** The pile has just changed */
	active: 150,
	/** A hand is probably in the way */
	moving: 1000,
	/** The top card is known. It must be shorter than FORGET_AFTER (tracker) */
	resting: 3000
};

// Readings of a still pile, after which it's left alone
const MIN_STILL_READINGS = 3;
const MAX_STILL_READINGS = 8;

/** Average difference between two images (0-255), above which it's movement */
const MOTION_THRESHOLD = 3;

/** Side of the tiny image used to detect movement */
const SAMPLE_SIZE = 32;

/**
 * Decides when the model must run: mostly after a movement.
 *
 * Running it all the time made Safari reload the page on iPhone after 30-40
 * seconds, probably out of memory. Detecting movement is almost free instead.
 */
export class ReadingSchedule {
	/** See MOTION_THRESHOLD */
	motion = 0;
	isMoving = false;
	/** When the last movement was seen */
	lastMotion = performance.now();

	private context: CanvasRenderingContext2D;
	private previousSample: Uint8ClampedArray | null = null;
	private lastCheck = 0;
	private lastReading = -Infinity;
	private stillReadings = 0;
	private isResting = false;

	constructor(private video: HTMLVideoElement) {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = SAMPLE_SIZE;
		const context = canvas.getContext('2d', { willReadFrequently: true });
		if (!context) throw new Error('Canvas non disponibile');
		this.context = context;
	}

	/** To be called at every frame: `true` if it's time to read the pile */
	isReadingDue(now: number): boolean {
		if (now - this.lastCheck >= CHECK_INTERVAL) {
			this.lastCheck = now;
			this.checkMotion(now);
		}

		const pace = this.isMoving
			? 'moving'
			: this.isResting
			? 'resting'
			: 'active';
		if (now - this.lastReading < READING_INTERVAL[pace]) return false;
		this.lastReading = now;
		return true;
	}

	/** To be called after every reading */
	update(isSettled: boolean) {
		if (this.isMoving) return;
		this.stillReadings++;
		this.isResting =
			this.stillReadings >=
			(isSettled ? MIN_STILL_READINGS : MAX_STILL_READINGS);
	}

	private checkMotion(now: number) {
		drawCentralSquare(this.context, this.video, SAMPLE_SIZE);
		const { data } = this.context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

		let difference = 0;
		if (this.previousSample) {
			// Green only: it's enough
			for (let i = 1; i < data.length; i += 4) {
				difference += Math.abs(data[i] - this.previousSample[i]);
			}
		}
		this.previousSample = data;
		this.motion = difference / (SAMPLE_SIZE * SAMPLE_SIZE);

		this.isMoving = this.motion > MOTION_THRESHOLD;
		if (this.isMoving) {
			this.lastMotion = now;
			this.stillReadings = 0;
			this.isResting = false;
		}
	}
}
