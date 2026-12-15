// index.js
'use strict';

/**
 * Beam class for simple structural analysis of a simply supported beam.
 * Supports uniform distributed loads and single point loads.
 */
class Beam {
    /**
     * Create a new Beam instance.
     * @param {number} length - Length of the beam (L) in meters, must be > 0.
     * @param {number} modulusOfElasticity - Modulus of Elasticity (E) in Pascals, must be > 0.
     * @param {number} momentOfInertia - Second moment of area (I) in m^4, must be > 0.
     */
    constructor(length, modulusOfElasticity, momentOfInertia) {
        this._validatePositiveNumber(length, 'length');
        this._validatePositiveNumber(modulusOfElasticity, 'modulusOfElasticity');
        this._validatePositiveNumber(momentOfInertia, 'momentOfInertia');

        this.L = length;
        this.E = modulusOfElasticity;
        this.I = momentOfInertia;
    }

    /**
     * Validate that a value is a finite positive number.
     * @private
     */
    _validatePositiveNumber(value, name) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
            throw new Error(`Invalid ${name}: must be a positive finite number.`);
        }
    }

    /**
     * Compute results for a uniform distributed load.
     * @param {number} w - Load intensity (N/m), must be >= 0.
     * @returns {{maxBendingMoment:number, maxDeflection:number}} Results.
     *
     * Formulas:
     *   M_max = w * L^2 / 8
     *   δ_max = (5 * w * L^4) / (384 * E * I)
     */
    uniformLoad(w) {
        this._validateNonNegativeNumber(w, 'uniform load intensity w');

        const L = this.L;
        const E = this.E;
        const I = this.I;

        const maxBendingMoment = (w * L * L) / 8;
        const maxDeflection = (5 * w * Math.pow(L, 4)) / (384 * E * I);

        return {
            type: 'uniform',
            w,
            maxBendingMoment,
            maxDeflection
        };
    }

    /**
     * Compute results for a single point load.
     * @param {number} P - Load magnitude (N), must be >= 0.
     * @param {number} a - Distance from left support to load (m), 0 < a < L.
     * @returns {{maxBendingMoment:number, maxDeflection:number}} Results.
     *
     * Formulas:
     *   b = L - a
     *   M_max = P * a * b / L
     *   δ_max at load point = (P * a * b * b) / (3 * E * I * L)
     */
    pointLoad(P, a) {
        this._validateNonNegativeNumber(P, 'point load magnitude P');
        this._validatePositiveNumber(a, 'distance a');
        if (a >= this.L) {
            throw new Error(`Invalid distance a: must be less than beam length (${this.L}).`);
        }

        const L = this.L;
        const E = this.E;
        const I = this.I;
        const b = L - a;

        const maxBendingMoment = (P * a * b) / L;
        const maxDeflection = (P * a * Math.pow(b, 2)) / (3 * E * I * L);

        return {
            type: 'point',
            P,
            a,
            maxBendingMoment,
            maxDeflection
        };
    }

    /**
     * Validate that a number is non‑negative (>= 0).
     * @private
     */
    _validateNonNegativeNumber(value, name) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
            throw new Error(`Invalid ${name}: must be a non‑negative finite number.`);
        }
    }

    /**
     * Factory method to create a Beam from a plain object.
     * @param {{length:number, E:number, I:number}} obj
     * @returns {Beam}
     */
    static fromObject(obj) {
        if (typeof obj !== 'object' || obj === null) {
            throw new Error('Input must be an object with length, E, and I properties.');
        }
        const { length, E, I } = obj;
        return new Beam(length, E, I);
    }
}

/**
 * Process a JSON description of a beam and its loads.
 * @param {object} data - Parsed JSON input.
 * @returns {object} Result object ready for JSON.stringify.
 */
function processBeamData(data) {
    if (!data || typeof data !== 'object') {
        throw new Error('Input data must be a JSON object.');
    }

    const beam = Beam.fromObject({
        length: data.length,
        E: data.E,
        I: data.I
    });

    if (!Array.isArray(data.loads)) {
        throw new Error('`loads` must be an array.');
    }

    const results = data.loads.map((load, idx) => {
        if (!load || typeof load !== 'object' || typeof load.type !== 'string') {
            throw new Error(`Load at index ${idx} is invalid or missing a type.`);
        }
        switch (load.type) {
            case 'uniform':
                return beam.uniformLoad(load.w);
            case 'point':
                return beam.pointLoad(load.P, load.a);
            default:
                throw new Error(`Unsupported load type "${load.type}" at index ${idx}.`);
        }
    });

    return {
        beam: {
            length: beam.L,
            modulusOfElasticity: beam.E,
            momentOfInertia: beam.I
        },
        results
    };
}

/**
 * Entry point when the script is executed directly.
 */
async function main() {
    try {
        let input = '';
        if (process.argv.length > 2) {
            // First argument after script name is a file path.
            const fs = require('fs');
            const path = require('path');
            const filePath = path.resolve(process.argv[2]);
            input = fs.readFileSync(filePath, 'utf8');
        } else {
            // Read from stdin.
            input = await new Promise((resolve, reject) => {
                let data = '';
                process.stdin.setEncoding('utf8');
                process.stdin.on('data', chunk => data += chunk);
                process.stdin.on('end', () => resolve(data));
                process.stdin.on('error', err => reject(err));
            });
        }

        if (!input.trim()) {
            throw new Error('No input provided.');
        }

        const jsonData = JSON.parse(input);
        const output = processBeamData(jsonData);
        process.stdout.write(JSON.stringify(output, null, 2));
    } catch (err) {
        console.error