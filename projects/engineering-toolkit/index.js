// index.js
// Advanced Engineering Project - Spring-Mass-Damper Simulation
// ----------------------------------------------------------
// This module provides a robust simulation engine for a
// second‑order linear system (mass‑spring‑damper) using a
// classic 4th‑order Runge‑Kutta (RK4) integrator.
//
// Equation of motion:
//   m * x''(t) + c * x'(t) + k * x(t) = F(t)
//   where:
//     m = mass (kg)
//     c = damping coefficient (N·s/m)
//     k = spring stiffness (N/m)
//     F(t) = external force function (N)
//
// The state vector is defined as:
//   y = [x, v]ᵀ   with v = x' (velocity)
// The derivative function:
//   dy/dt = [v, (F(t) - c*v - k*x)/m]ᵀ
//
// The RK4 algorithm advances the state from tₙ to tₙ₊₁
// with step size h:
//
//   k1 = f(tₙ, yₙ)
//   k2 = f(tₙ + h/2, yₙ + h*k1/2)
//   k3 = f(tₙ + h/2, yₙ + h*k2/2)
//   k4 = f(tₙ + h,   yₙ + h*k3)
//   yₙ₊₁ = yₙ + (h/6)*(k1 + 2*k2 + 2*k3 + k4)
//
// ----------------------------------------------------------

'use strict';
const fs = require('fs');
const path = require('path');

/**
 * @typedef {Object} SimulationResult
 * @property {number[]} time - Array of time stamps.
 * @property {number[]} position - Array of positions x(t).
 * @property {number[]} velocity - Array of velocities v(t).
 */

/**
 * Class representing a spring‑mass‑damper system simulation.
 */
class SpringMassDamperSimulator {
  /**
   * Create a simulator.
   * @param {Object} config - Configuration object.
   * @param {number} config.mass - Mass (kg), must be > 0.
   * @param {number} config.damping - Damping coefficient (N·s/m), >= 0.
   * @param {number} config.stiffness - Spring stiffness (N/m), must be > 0.
   * @param {function(number):number} [config.force] - External force function F(t) in Newtons.
   * @param {number} [config.initialPosition=0] - Initial displacement (m).
   * @param {number} [config.initialVelocity=0] - Initial velocity (m/s).
   */
  constructor(config) {
    this._validateConfig(config);
    this.m = config.mass;
    this.c = config.damping;
    this.k = config.stiffness;
    this.F = typeof config.force === 'function' ? config.force : () => 0;
    this.x0 = Number.isFinite(config.initialPosition) ? config.initialPosition : 0;
    this.v0 = Number.isFinite(config.initialVelocity) ? config.initialVelocity : 0;
  }

  /**
   * Validate configuration parameters.
   * @private
   * @param {Object} cfg
   */
  _validateConfig(cfg) {
    if (typeof cfg !== 'object' || cfg === null) {
      throw new TypeError('Configuration must be a non‑null object.');
    }
    if (typeof cfg.mass !== 'number' || cfg.mass <= 0 || !Number.isFinite(cfg.mass)) {
      throw new RangeError('mass must be a positive finite number.');
    }
    if (typeof cfg.damping !== 'number' || cfg.damping < 0 || !Number.isFinite(cfg.damping)) {
      throw new RangeError('damping must be a non‑negative finite number.');
    }
    if (typeof cfg.stiffness !== 'number' || cfg.stiffness <= 0 || !Number.isFinite(cfg.stiffness)) {
      throw new RangeError('stiffness must be a positive finite number.');
    }
    if (cfg.force !== undefined && typeof cfg.force !== 'function') {
      throw new TypeError('force must be a function taking time (number) and returning force (number).');
    }
    if (cfg.initialPosition !== undefined && typeof cfg.initialPosition !== 'number') {
      throw new TypeError('initialPosition must be a number.');
    }
    if (cfg.initialVelocity !== undefined && typeof cfg.initialVelocity !== 'number') {
      throw new TypeError('initialVelocity must be a number.');
    }
  }

  /**
   * Derivative function dy/dt = f(t, y).
   * @private
   * @param {number} t - Current time.
   * @param {number[]} y - State vector [x, v].
   * @returns {number[]} Derivative vector [dx/dt, dv/dt].
   */
  _derivative(t, y) {
    const x = y[0];
    const v = y[1];
    const force = this.F(t);
    const a = (force - this.c * v - this.k * x) / this.m; // a = x''

    return [v, a];
  }

  /**
   * Perform a single RK4 integration step.
   * @private
   * @param {number} t - Current time.
   * @param {number[]} y - Current state vector.
   * @param {number} h - Step size.
   * @returns {number[]} New state vector after step.
   */
  _rk4Step(t, y, h) {
    const k1 = this._derivative(t, y);
    const yk2 = [y[0] + 0.5 * h * k1[0], y[1] + 0.5 * h * k1[1]];
    const k2 = this._derivative(t + 0.5 * h, yk2);
    const yk3 = [y[0] + 0.5 * h * k2[0], y[1] + 0.5 * h * k2[1]];
    const k3 = this._derivative(t + 0.5 * h, yk3);
    const yk4 = [y[0] + h * k3[0], y[1] + h * k3[1]];
    const k4 = this._derivative(t + h, yk4);

    const xNext = y[0] + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    const vNext = y[1] + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);

    return [xNext, vNext];
  }

  /**
   * Run the simulation.
   * @param {Object} options - Simulation options.
   * @param {number} options.tStart - Start time (s).
   * @param {number} options.tEnd - End time (s), must be > tStart.
   * @param {number} [options.timeStep=0.01] - Integration step size (s), > 0.
   * @returns {SimulationResult} Time series data.
   */
  run(options) {
    this._validateRunOptions(options);
    const { tStart, tEnd, timeStep } = options;

    const steps = Math.ceil((tEnd - tStart) / timeStep);
    const time = new Array(steps + 1);
    const position = new Array(steps + 1);
    const velocity = new Array(steps + 1);

    let t = tStart;
    let y = [this.x0, this.v0];

    for (let i = 0; i <= steps; i++) {
      time[i] = t;
      position[i] = y[0];
      velocity[i] = y[1];
      y = this._rk4Step(t, y, timeStep);
      t += timeStep;