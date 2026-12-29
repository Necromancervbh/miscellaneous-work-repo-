"use strict";

/**
 * Advanced Engineering Project
 * Provides utilities for basic structural analysis of beams.
 *
 * Mathematical formulas used:
 * 1. Deflection of a simply supported beam with a central point load P:
 *    δ = (P * L³) / (48 * E * I)
 *    where:
 *      P = point load (N)
 *      L = span length (m)
 *      E = Young's modulus (Pa)
 *      I = second moment of area (m⁴)
 *
 * 2. Deflection of a simply supported beam with a uniformly distributed load w:
 *    δ = (5 * w * L⁴) / (384 * E * I)
 *    where:
 *      w = load per unit length (N/m)
 *
 * 3. Bending stress at a distance y from the neutral axis:
 *    σ = (M * y) / I
 *    where:
 *      M = bending moment (N·m)
 *      y = distance from neutral axis (m)
 *
 * 4. Natural frequency of a simply supported beam (first mode):
 *    f₁ = (1.875²) / (2π) * sqrt(E * I / (ρ * A * L⁴))
 *    where:
 *      ρ = material density (kg/m³)
 *      A = cross‑sectional area (m²)
 */

class ValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "ValidationError";
    }
}

/**
 * Validates that a value is a finite number greater than zero.
 * @param {any} value - Value to validate.
 * @param {string} name - Name of the parameter (for error messages).
 * @throws {ValidationError}
 */
function validatePositiveNumber(value, name) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new ValidationError(`${name} must be a positive finite number. Received: ${value}`);
    }
}

/**
 * Represents a material with mechanical properties.
 */
class Material {
    /**
     * @param {Object} options
     * @param {string} options.name - Human readable name.
     * @param {number} options.youngModulus - Young's modulus E (Pa).
     * @param {number} options.density - Density ρ (kg/m³).
     */
    constructor({ name, youngModulus, density }) {
        if (typeof name !== "string" || name.trim() === "") {
            throw new ValidationError("Material name must be a non‑empty string.");
        }
        validatePositiveNumber(youngModulus, "youngModulus");
        validatePositiveNumber(density, "density");

        this.name = name.trim();
        this.E = youngModulus;
        this.rho = density;
    }
}

/**
 * Represents a prismatic beam.
 */
class Beam {
    /**
     * @param {Object} options
     * @param {number} options.length - Span length L (m).
     * @param {number} options.crossSectionArea - Area A (m²).
     * @param {number} options.momentOfInertia - Second moment of area I (m⁴).
     * @param {Material} options.material - Material instance.
     */
    constructor({ length, crossSectionArea, momentOfInertia, material }) {
        validatePositiveNumber(length, "length");
        validatePositiveNumber(crossSectionArea, "crossSectionArea");
        validatePositiveNumber(momentOfInertia, "momentOfInertia");
        if (!(material instanceof Material)) {
            throw new ValidationError("material must be an instance of Material.");
        }

        this.L = length;
        this.A = crossSectionArea;
        this.I = momentOfInertia;
        this.material = material;
    }

    /**
     * Computes deflection under a central point load.
     * @param {number} pointLoad - Load P (N).
     * @returns {number} Deflection δ (m).
     */
    deflectionPointLoad(pointLoad) {
        validatePositiveNumber(pointLoad, "pointLoad");
        // δ = (P * L³) / (48 * E * I)
        const { L, I, material } = this;
        const δ = (pointLoad * Math.pow(L, 3)) / (48 * material.E * I);
        return δ;
    }

    /**
     * Computes deflection under a uniformly distributed load.
     * @param {number} uniformLoad - Load per unit length w (N/m).
     * @returns {number} Deflection δ (m).
     */
    deflectionUniformLoad(uniformLoad) {
        validatePositiveNumber(uniformLoad, "uniformLoad");
        // δ = (5 * w * L⁴) / (384 * E * I)
        const { L, I, material } = this;
        const δ = (5 * uniformLoad * Math.pow(L, 4)) / (384 * material.E * I);
        return δ;
    }

    /**
     * Computes maximum bending stress for a given moment.
     * @param {number} moment - Bending moment M (N·m).
     * @param {number} distanceFromNeutralAxis - Distance y (m), must be ≤ c where c = h/2.
     * @returns {number} Stress σ (Pa).
     */
    bendingStress(moment, distanceFromNeutralAxis) {
        validatePositiveNumber(moment, "moment");
        validatePositiveNumber(distanceFromNeutralAxis, "distanceFromNeutralAxis");
        const { I } = this;
        const σ = (moment * distanceFromNeutralAxis) / I;
        return σ;
    }

    /**
     * Computes the first natural frequency of the beam (simply supported).
     * @returns {number} Frequency f₁ (Hz).
     */
    firstNaturalFrequency() {
        const { L, I, A, material } = this;
        // f₁ = (1.875²) / (2π) * sqrt(E * I / (ρ * A * L⁴))
        const coeff = Math.pow(1.875, 2) / (2 * Math.PI);
        const sqrtTerm = Math.sqrt((material.E * I) / (material.rho * A * Math.pow(L, 4)));
        return coeff * sqrtTerm;
    }

    /**
     * Returns a summary object with key properties.
     * @returns {Object}
     */
    summary() {
        return {
            length: this.L,
            area: this.A,
            momentOfInertia: this.I,
            material: this.material.name,
            youngModulus: this.material.E,
            density: this.material.rho,
        };
    }
}

/**
 * Parses a JSON configuration and returns a Beam instance.
 * Expected JSON schema:
 * {
 *   "length": number,
 *   "crossSectionArea": number,
 *   "momentOfInertia": number,
 *   "material": {
 *     "name": string,
 *     "youngModulus": number,
 *     "density": number
 *   }
 * }
 *
 * @param {string} jsonString - JSON string describing the beam.
 * @returns {Beam}
 * @throws {Error} If parsing fails or validation fails.
 */
function beamFromJSON(jsonString) {
    let config;
    try {
        config = JSON.parse(jsonString);
    } catch (e) {
        throw new Error("Invalid JSON string.");
    }

    if (typeof config !== "object" || config === null) {
        throw new ValidationError("Configuration must be an object.");
    }

    const { length, crossSectionArea, momentOfInertia, material } = config;

    const mat = new Material({
        name: material?.name,
        youngModulus: material?.youngModulus,
        density: material?.density,
    });

    return new Beam({
        length,
        crossSectionArea,
        momentOfInertia