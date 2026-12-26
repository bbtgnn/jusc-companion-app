import type { Pip } from './cardDetector';

/** How many readings in a row must agree */
const STABLE_READINGS = 3;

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
	/** Both opposite corners are visible */
	paired: boolean;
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
	private readings: Array<TopCard> = [];

	/** Returns the card only when it has just become the top one */
	update(pips: Array<Pip>, now: number): TopCard | null {
		for (const [code, time] of this.lastSeen) {
			if (now - time > FORGET_AFTER) this.lastSeen.delete(code);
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
				visible.forEach((card) => this.lastSeen.set(card.code, now));
				this.isSettled = true;
			}
			return null;
		}

		if (this.readings[0]?.code !== top.code) this.readings = [];
		this.readings.push(top);
		if (this.readings.length < STABLE_READINGS) return null;

		const sum = this.readings.reduce((acc, r) => acc + r.confidence, 0);
		this.current = {
			code: top.code,
			confidence: sum / this.readings.length
		};
		this.readings = [];
		this.isSettled = true;
		visible.forEach((card) => this.lastSeen.set(card.code, now));
		return this.current;
	}

	private chooseTop(visible: Array<VisibleCard>): VisibleCard | null {
		// If the current card is hidden, a card that was already there isn't the
		// new top one: a hand is probably covering the pile. It can be chosen only
		// once the current card has been forgotten
		const candidates = visible.filter(
			(card) =>
				!this.current ||
				card.code === this.current.code ||
				!this.lastSeen.has(card.code)
		);
		if (visible.length === 1) return candidates[0] ?? null;

		const paired = candidates.filter((card) => card.paired);
		const added = paired.filter((card) => !this.lastSeen.has(card.code));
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
		paired: group.some((a, i) =>
			group.slice(i + 1).some((b) => areOpposite(a, b))
		)
	}));
}

function areOpposite(a: Pip, b: Pip): boolean {
	const size = (pip: Pip) => Math.max(pip.width, pip.height);
	const distance = Math.hypot(a.x - b.x, a.y - b.y) / ((size(a) + size(b)) / 2);
	return distance >= MIN_PAIR_DISTANCE && distance <= MAX_PAIR_DISTANCE;
}
