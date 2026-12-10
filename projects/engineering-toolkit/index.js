'use strict';

/**
 * Unit conversion utilities.
 * Supports length (m, cm, mm, in, ft), force (N, kN, lbf), stress (Pa, kPa, MPa, GPa, psi).
 */
const UnitConverter = (() => {
  const lengthFactors = {
    m: 1,
    cm: 0.01,
    mm: 0.001,
    in: 0.0254,
    ft: 0.3048,
  };

  const forceFactors = {
    N: 1,
    kN: 1000,
    lbf: 4.4482216152605,
  };

  const stressFactors = {
    Pa: 1,
    kPa: 1e3,
    MPa: 1e6,
    GPa: 1e9,
    psi: 6894.757293168361,
  };

  function validateUnit(value, unit, map, type) {
    if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) {
      throw new TypeError(`${type} value must be a finite number.`);
    }
    if (!map.hasOwnProperty(unit)) {
      throw new Error(`Unsupported ${type} unit: ${unit}`);
    }
  }

  function convertLength(value, fromUnit, toUnit) {
    validateUnit(value, fromUnit, lengthFactors, 'Length');
    validateUnit(value, toUnit, lengthFactors, 'Length');
    const meters = value * lengthFactors[fromUnit];
    return meters / lengthFactors[toUnit];
  }

  function convertForce(value, fromUnit, toUnit) {
    validateUnit(value, fromUnit, forceFactors, 'Force');
    validateUnit(value, toUnit, forceFactors, 'Force');
    const newtons = value * forceFactors[fromUnit];
    return newtons / forceFactors[toUnit];
  }

  function convertStress(value, fromUnit, toUnit) {
    validateUnit(value, fromUnit, stressFactors, 'Stress');
    validateUnit(value, toUnit, stressFactors, 'Stress');
    const pascals = value * stressFactors[fromUnit];
    return pascals / stressFactors[toUnit];
  }

  return {
    convertLength,
    convertForce,
    convertStress,
  };
})();

/**
 * Material class representing engineering material properties.
 */
class Material {
  /**
   * @param {Object} options
   * @param {number} options.density - Density in kg/m³.
   * @param {number} options.youngModulus - Young's modulus in Pa.
   * @param {number} options.poissonRatio - Poisson's ratio (dimensionless).
   */
  constructor({ density, youngModulus, poissonRatio }) {
    if (typeof density !== 'number' || density <= 0) {
      throw new TypeError('Density must be a positive number (kg/m³).');
    }
    if (typeof youngModulus !== 'number' || youngModulus <= 0) {
      throw new TypeError('Young\'s modulus must be a positive number (Pa).');
    }
    if (typeof poissonRatio !== 'number' || poissonRatio < 0 || poissonRatio >= 0.5) {
      throw new TypeError('Poisson\'s ratio must be between 0 (inclusive) and 0.5 (exclusive).');
    }
    this.density = density;
    this.youngModulus = youngModulus;
    this.poissonRatio = poissonRatio;
  }

  /**
   * Returns a shallow copy of the material properties.
   */
  getProperties() {
    return {
      density: this.density,
      youngModulus: this.youngModulus,
      poissonRatio: this.poissonRatio,
    };
  }
}

/**
 * Beam class for simple structural analysis.
 * Supports simply supported beams with uniform distributed load.
 */
class Beam {
  /**
   * @param {Object} options
   * @param {number|string} options.length - Length of the beam (numeric value).
   * @param {string} options.lengthUnit - Unit of length (e.g., 'm', 'cm', 'in').
   * @param {Material} options.material - Material instance.
   * @param {number|string} options.width - Width of rectangular cross-section.
   * @param {string} options.widthUnit - Unit of width.
   * @param {number|string} options.height - Height of rectangular cross-section.
   * @param {string} options.heightUnit - Unit of height.
   * @param {number|string} options.uniformLoad - Distributed load magnitude.
   * @param {string} options.loadUnit - Unit of load per length (e.g., 'N/m', 'kN/m', 'lbf/ft').
   */
  constructor({
    length,
    lengthUnit = 'm',
    material,
    width,
    widthUnit = 'm',
    height,
    heightUnit = 'm',
    uniformLoad,
    loadUnit = 'N/m',
  }) {
    if (!(material instanceof Material)) {
      throw new TypeError('material must be an instance of Material.');
    }
    this.material = material;

    // Convert geometric dimensions to meters.
    this.length = UnitConverter.convertLength(Number(length), lengthUnit, 'm');
    this.width = UnitConverter.convertLength(Number(width), widthUnit, 'm');
    this.height = UnitConverter.convertLength(Number(height), heightUnit, 'm');

    if (this.length <= 0 || this.width <= 0 || this.height <= 0) {
      throw new Error('Beam dimensions must be positive after conversion.');
    }

    // Parse load unit (e.g., 'N/m', 'kN/m', 'lbf/ft')
    const loadParts = loadUnit.split('/');
    if (loadParts.length !== 2) {
      throw new Error(`Invalid load unit format: ${loadUnit}`);
    }
    const [forceUnit, lengthUnitLoad] = loadParts;
    const loadValue = Number(uniformLoad);
    if (isNaN(loadValue) || loadValue < 0) {
      throw new TypeError('Uniform load must be a non‑negative number.');
    }
    const loadInNPerM = UnitConverter.convertForce(loadValue, forceUnit, 'N') /
      UnitConverter.convertLength(1, lengthUnitLoad, 'm');
    this.uniformLoad = loadInNPerM; // N/m
  }

  /**
   * Calculates the second moment of area (I) for a rectangular cross-section.
   * I = (b * h³) / 12
   * @returns {number} Moment of inertia in m⁴.
   */
  getMomentOfInertia() {
    const b = this.width;
    const h = this.height;
    return (b * Math.pow(h, 3)) / 12;
  }

  /**
   * Calculates maximum deflection for a simply supported beam under uniform load.
   * δ_max = (5 w L⁴) / (384 E I)
   * @returns {number} Deflection in meters.
   */
  getMaximumDeflection() {
    const w = this.uniformLoad; // N/m
    const L = this.length; // m
    const E = this.material.youngModulus; // Pa
    const I = this.getMomentOfInertia(); // m⁴
    const delta = (5 * w * Math.pow(L, 4)) / (384 * E * I);
    return delta;
  }

  /**
   * Calculates maximum bending stress for a simply supported beam under uniform load.
   * σ_max = (M_max * c) / I, where M_max = w L² / 8, c = h/2
   * @returns {number} Stress in