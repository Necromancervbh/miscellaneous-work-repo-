'use strict';

/**
 * Utility functions for input validation.
 */
const Validation = {
  /**
   * Checks if a value is a finite number.
   * @param {*} value - The value to check.
   * @returns {boolean}
   */
  isNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  },

  /**
   * Ensures a value is a positive finite number.
   * @param {*} value - The value to validate.
   * @param {string} name - Variable name for error messages.
   * @throws {TypeError} If the value is not a positive number.
   */
  requirePositiveNumber(value, name) {
    if (!this.isNumber(value) || value <= 0) {
      throw new TypeError(`${name} must be a positive finite number. Received: ${value}`);
    }
  },

  /**
   * Ensures a value is a non‑negative finite number.
   * @param {*} value - The value to validate.
   * @param {string} name - Variable name for error messages.
   * @throws {TypeError} If the value is not a non‑negative number.
   */
  requireNonNegativeNumber(value, name) {
    if (!this.isNumber(value) || value < 0) {
      throw new TypeError(`${name} must be a non‑negative finite number. Received: ${value}`);
    }
  },

  /**
   * Ensures a value is a function.
   * @param {*} value - The value to validate.
   * @param {string} name - Variable name for error messages.
   * @throws {TypeError} If the value is not a function.
   */
  requireFunction(value, name) {
    if (typeof value !== 'function') {
      throw new TypeError(`${name} must be a function. Received type: ${typeof value}`);
    }
  }
};

/**
 * Represents a prismatic beam under various loading conditions.
 * Supports simply supported beams with uniform distributed load (UDL) and
 * a single point load at the mid‑span.
 *
 * Formulas (Euler‑Bernoulli beam theory):
 *
 * 1. Shear force V(x) for UDL w:
 *    V(x) = w * (L/2 - x)                              (1)
 *
 * 2. Bending moment M(x) for UDL w:
 *    M(x) = w * x * (L - x) / 2                        (2)
 *
 * 3. Deflection y(x) for UDL w:
 *    y(x) = (w * x * (L³ - 2·L·x² + x³)) / (24·E·I)    (3)
 *
 * 4. Shear force V(x) for point load P at mid‑span:
 *    V(x) =  P/2   for x < L/2
 *          = -P/2   for x > L/2                      (4)
 *
 * 5. Bending moment M(x) for point load P at mid‑span:
 *    M(x) =  P·x/2               for x ≤ L/2
 *          =  P·(L - x)/2        for x ≥ L/2      (5)
 *
 * 6. Deflection y(x) for point load P at mid‑span:
 *    y(x) = (P·x·(L³ - 2·L·x² + x³)) / (48·E·I·L)   (6)
 *
 * 7. First natural frequency (cantilever approximation):
 *    f₁ = (1.875²) / (2π·L²) · √(E·I / (ρ·A))       (7)
 */
class Beam {
  /**
   * @param {Object} options
   * @param {number} options.length - Length of the beam (m). Must be > 0.
   * @param {number} options.modulusOfElasticity - Young's modulus E (Pa). Must be > 0.
   * @param {number} options.momentOfInertia - Second moment of area I (m⁴). Must be > 0.
   * @param {number} [options.area] - Cross‑sectional area A (m²). Required for frequency calculation.
   * @param {number} [options.density] - Material density ρ (kg/m³). Required for frequency calculation.
   * @param {Object} [options.load] - Load definition.
   * @param {'udl'|'point'} [options.load.type] - 'udl' for uniform distributed load, 'point' for a single load.
   * @param {number} [options.load.magnitude] - Load magnitude w (N/m) for UDL or P (N) for point load.
   */
  constructor(options) {
    if (typeof options !== 'object' || options === null) {
      throw new TypeError('Options must be a non‑null object.');
    }

    const {
      length,
      modulusOfElasticity,
      momentOfInertia,
      area,
      density,
      load = {}
    } = options;

    Validation.requirePositiveNumber(length, 'length');
    Validation.requirePositiveNumber(modulusOfElasticity, 'modulusOfElasticity');
    Validation.requirePositiveNumber(momentOfInertia, 'momentOfInertia');

    if (area !== undefined) Validation.requirePositiveNumber(area, 'area');
    if (density !== undefined) Validation.requirePositiveNumber(density, 'density');

    this.L = length;
    this.E = modulusOfElasticity;
    this.I = momentOfInertia;
    this.A = area; // optional
    this.rho = density; // optional

    // Load handling
    const { type = 'udl', magnitude = 0 } = load;
    if (!['udl', 'point'].includes(type)) {
      throw new TypeError(`load.type must be either 'udl' or 'point'. Received: ${type}`);
    }
    Validation.requireNonNegativeNumber(magnitude, 'load.magnitude');

    this.load = {
      type,
      magnitude
    };
  }

  /**
   * Validates that a position x lies within the beam domain [0, L].
   * @param {number} x
   * @throws {RangeError}
   */
  _assertPosition(x) {
    if (!Validation.isNumber(x) || x < 0 || x > this.L) {
      throw new RangeError(`Position x must be a number in the range [0, ${this.L}]. Received: ${x}`);
    }
  }

  /**
   * Shear force V(x) at position x.
   * @param {number} x - Distance from the left support (m).
   * @returns {number} Shear force in Newtons (N). Positive upward.
   */
  shearForceAt(x) {
    this._assertPosition(x);
    const { type, magnitude } = this.load;

    if (type === 'udl') {
      // V(x) = w * (L/2 - x)
      return magnitude * (this.L / 2 - x);
    }

    // point load at mid‑span
    const mid = this.L / 2;
    if (x < mid) {
      return magnitude / 2;
    } else if (x > mid) {
      return -magnitude / 2