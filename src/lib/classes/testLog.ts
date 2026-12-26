import type { Backend } from './cardDetector';

const STORAGE_KEY = 'camera-tests';
const MAX_RUNS = 10;

/** Milliseconds between two saves */
const SAVE_INTERVAL = 500;

/** A session with the camera on */
export interface TestRun {
	/** Date of the start, in milliseconds */
	date: number;
	backend: Backend;
	readings: number;
	/** Since the model is ready */
	seconds: number;
	/** `left`: the page was closed or hidden */
	end: 'crash' | 'stopped' | 'left';
}

/**
 * Remembers how the last tests ended, even if the browser kills the page.
 *
 * No code runs when that happens. So a running test is always saved as a crash,
 * and it's corrected if it ends in any other way.
 */
export class TestLog {
	/** Latest first */
	runs: Array<TestRun> = load();

	private readyAt = 0;
	private lastSave = 0;

	start(backend: Backend) {
		const run: TestRun = {
			date: Date.now(),
			backend,
			readings: 0,
			seconds: 0,
			end: 'crash'
		};
		this.runs = [run, ...this.runs].slice(0, MAX_RUNS);
		this.save();
	}

	/** The model has been loaded: it may be a different build than expected */
	ready(backend: Backend) {
		this.readyAt = Date.now();
		this.runs[0].backend = backend;
		this.save();
	}

	/** To be called often while the test is running */
	update(readings: number) {
		this.runs[0].readings = readings;
		this.runs[0].seconds = (Date.now() - this.readyAt) / 1000;
		if (Date.now() - this.lastSave >= SAVE_INTERVAL) this.save();
	}

	end(end: TestRun['end']) {
		this.runs[0].end = end;
		this.save();
	}

	private save() {
		this.lastSave = Date.now();
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.runs));
		} catch {
			// Storage may be full or disabled: the test works anyway
		}
	}
}

function load(): Array<TestRun> {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
	} catch {
		return [];
	}
}
