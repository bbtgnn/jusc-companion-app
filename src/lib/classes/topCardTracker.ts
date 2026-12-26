import { getArea, type Area, type Pip } from './cardDetector';

/** How many readings in a row must agree */
const STABLE_READINGS = 3;

/**
 * Fewer are needed when both opposite corners are read with a high confidence,
 * because they already agree with each other
 */
const CLEAR_STABLE_READINGS = 2;
const CLEAR_CONFIDENCE = 0.6;

/** One is enough, if the card isn't moving */
const SURE_CONFIDENCE = 0.7;

/** Milliseconds after which a card that is no longer visible is forgotten */
const FORGET_AFTER = 10_000;

// Distance between opposite corners of a card, relative to the corner size
const MIN_PAIR_DISTANCE = 2.5;
const MAX_PAIR_DISTANCE = 10;

export interface TopCard {
	code: string;
	/** Average of the readings that led to this card */
	confidence: number;
}

interface VisibleCard extends TopCard {
	/**
	 * Confidence of the worst of two opposite corners, 0 if they aren't both
	 * visible
	 */
	pairConfidence: number;
	area: Area;
}

/**
 * Finds out which card is on top of the pile.
 *
 * The model only finds card corners, including the ones of buried cards that
 * stick out. The card on top shows two opposite corners, and it wasn't there
 * before. When in doubt no card is chosen: a missed card is better than a wrong
 * one.
 */
export class TopCardTracker {
	current: TopCard | null = null;

	/** The last reading had no doubts: more readings wouldn't change the result */
	isSettled = false;

	private lastSeen = new Map<string, number>();
	/** The cards above that have been on top, or that have shown two corners */
	private confirmed = new Set<string>();
	private readings: Array<VisibleCard> = [];

	/** Returns the card only when it has just become the top one */
	update(
		pips: Array<Pip>,
		now: number,
		isMovingIn: (area: Area) => boolean
	): TopCard | null {
		for (const [code, time] of this.lastSeen) {
			if (now - time <= FORGET_AFTER) continue;
			this.lastSeen.delete(code);
			this.confirmed.delete(code);
		}
		if (this.current && !this.lastSeen.has(this.current.code)) {
			this.current = null;
		}

		const visible = groupPips(pips);
		visible
			.filter((card) => this.lastSeen.has(card.code))
			.forEach((card) => this.lastSeen.set(card.code, now));

		const top = this.chooseTop(visible);
		this.isSettled = visible.length === 0;

		if (!top || top.code === this.current?.code) {
			this.readings = [];
			// These cards are under the current one: they aren't new anymore
			if (top) {
				this.remember(visible, now);
				this.isSettled = true;
			}
			return null;
		}

		if (this.readings[0]?.code !== top.code) this.readings = [];
		this.readings.push(top);
		if (this.readings.length < this.countNeededReadings(isMovingIn(top.area)))
			return null;

		const sum = this.readings.reduce((acc, r) => acc + r.confidence, 0);
		this.current = {
			code: top.code,
			confidence: sum / this.readings.length
		};
		this.readings = [];
		this.isSettled = true;
		this.confirmed.add(top.code);
		this.remember(visible, now);
		return this.current;
	}

	private remember(visible: Array<VisibleCard>, now: number) {
		for (const card of visible) {
			this.lastSeen.set(card.code, now);
			if (card.pairConfidence > 0) this.confirmed.add(card.code);
		}
	}

	/**
	 * A single corner may have been a mistake, e.g. a half-covered 10 of diamonds:
	 * it doesn't count, if now the card shows two corners
	 */
	private isKnown(card: VisibleCard): boolean {
		return card.pairConfidence > 0
			? this.confirmed.has(card.code)
			: this.lastSeen.has(card.code);
	}

	private countNeededReadings(isMoving: boolean): number {
		const confidence = Math.min(...this.readings.map((r) => r.pairConfidence));
		if (confidence >= SURE_CONFIDENCE && !isMoving) return 1;
		return confidence >= CLEAR_CONFIDENCE
			? CLEAR_STABLE_READINGS
			: STABLE_READINGS;
	}

	private chooseTop(visible: Array<VisibleCard>): VisibleCard | null {
		// If the current card is hidden, a card that was already there isn't the
		// new top one: a hand is probably covering the pile. It can be chosen only
		// once the current card has been forgotten
		const candidates = visible.filter(
			(card) =>
				!this.current || card.code === this.current.code || !this.isKnown(card)
		);
		if (visible.length === 1) return candidates[0] ?? null;

		const paired = candidates.filter((card) => card.pairConfidence > 0);
		const added = paired.filter((card) => !this.isKnown(card));
		if (added.length > 0) return added.length === 1 ? added[0] : null;
		return paired.length === 1 ? paired[0] : null;
	}
}

/** Joins the corners of the same card */
function groupPips(pips: Array<Pip>): Array<VisibleCard> {
	const groups = new Map<string, Array<Pip>>();
	for (const pip of pips) {
		groups.set(pip.code, [...(groups.get(pip.code) ?? []), pip]);
	}
	return [...groups].map(([code, group]) => ({
		code,
		confidence: Math.max(...group.map((pip) => pip.confidence)),
		pairConfidence: getPairConfidence(group),
		area: getArea(group)
	}));
}

function getPairConfidence(pips: Array<Pip>): number {
	const pairs = pips.flatMap((a, i) =>
		pips
			.slice(i + 1)
			.filter((b) => areOpposite(a, b))
			.map((b) => Math.min(a.confidence, b.confidence))
	);
	return Math.max(0, ...pairs);
}

function areOpposite(a: Pip, b: Pip): boolean {
	const size = (pip: Pip) => Math.max(pip.width, pip.height);
	const distance = Math.hypot(a.x - b.x, a.y - b.y) / ((size(a) + size(b)) / 2);
	return distance >= MIN_PAIR_DISTANCE && distance <= MAX_PAIR_DISTANCE;
}
