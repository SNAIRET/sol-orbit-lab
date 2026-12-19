function computeSolarDayLength(siderealDays, orbitDays, rotationSign = 1) {
    if (!Number.isFinite(siderealDays) || siderealDays === 0) return null;
    const sid = Math.abs(siderealDays);
    if (!Number.isFinite(orbitDays) || orbitDays === 0) return sid;
    const sign = rotationSign === 0 ? 1 : Math.sign(rotationSign);
    const denom = (1 / sid) - (sign * (1 / Math.abs(orbitDays)));
    if (!Number.isFinite(denom)) return sid;
    // Synchronous prograde rotation has an infinite solar day.
    if (denom === 0) return Number.POSITIVE_INFINITY;
    return Math.abs(1 / denom);
}
