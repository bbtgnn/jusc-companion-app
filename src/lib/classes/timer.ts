/**
 * Countdown timer.
 *
 * The elapsed time is always read from the clock, never counted in ticks:
 * browsers delay or pause intervals when the page is hidden or the phone is
 * locked, so counting ticks would make the timer run late.
 */
export class Timer {
	private startedAt = 0;
	private interval: ReturnType<typeof setInterval> | null = null;

	/**
	 * @param duration Milliseconds
	 * @param onEnd Called once, only when the time runs out (not on `stop`)
	 * @param onUpdate Called with the elapsed milliseconds
	 * @param refresh How often the clock is checked, in milliseconds
	 */
	constructor(
		private duration: number,
		private onEnd: () => void,
		private onUpdate: (elapsed: number) => void,
		private refresh = 200
	) {}

	start() {
		this.clear();
		this.startedAt = Date.now();
		this.onUpdate(0);
		this.interval = setInterval(() => this.tick(), this.refresh);
	}

	/** Interrupts the timer and resets it, without calling `onEnd` */
	stop() {
		this.clear();
		this.onUpdate(0);
	}

	private tick() {
		const elapsed = Date.now() - this.startedAt;
		if (elapsed < this.duration) {
			this.onUpdate(elapsed);
		} else {
			this.clear();
			this.onEnd();
		}
	}

	private clear() {
		if (this.interval !== null) {
			clearInterval(this.interval);
			this.interval = null;
		}
	}
}
