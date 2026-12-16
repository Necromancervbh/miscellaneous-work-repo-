class Matrix {
    /**
     * Create a Matrix from a 2D array.
     * @param {number[][]} data - 2D array of numbers.
     */
    constructor(data) {
        if (!Array.isArray(data) || data.length === 0) {
            throw new Error('Matrix data must be a non-empty 2D array.');
        }
        const rowLength = data[0].length;
        if (rowLength === 0) {
            throw new Error('Matrix rows must have at least one element.');
        }
        for (let i = 0; i < data.length; i++) {
            if (!Array.isArray(data[i]) || data[i].length !== rowLength) {
                throw new Error('All rows in the matrix must be arrays of equal length.');
            }
            for (let j = 0; j < data[i].length; j++) {
                if (typeof data[i][j] !== 'number' || !Number.isFinite(data[i][j])) {
                    throw new Error('Matrix elements must be finite numbers.');
                }
            }
        }
        this._data = data.map(row => row.slice()); // deep copy
        this._rows = data.length;
        this._cols = rowLength;
    }

    static fromArray(arr) {
        return new Matrix(arr);
    }

    get rows() {
        return this._rows;
    }

    get cols() {
        return this._cols;
    }

    /**
     * Return a deep copy of the underlying data.
     * @returns {number[][]}
     */
    toArray() {
        return this._data.map(row => row.slice());
    }

    /**
     * Add another matrix.
     * @param {Matrix} other
     * @returns {Matrix}
     */
    add(other) {
        if (!(other instanceof Matrix)) {
            throw new Error('Argument must be a Matrix.');
        }
        if (this.rows !== other.rows || this.cols !== other.cols) {
            throw new Error('Matrices dimensions must match for addition.');
        }
        const result = [];
        for (let i = 0; i < this.rows; i++) {
            const row = [];
            for (let j = 0; j < this.cols; j++) {
                row.push(this._data[i][j] + other._data[i][j]);
            }
            result.push(row);
        }
        return new Matrix(result);
    }

    /**
     * Multiply by another matrix.
     * @param {Matrix} other
     * @returns {Matrix}
     */
    multiply(other) {
        if (!(other instanceof Matrix)) {
            throw new Error('Argument must be a Matrix.');
        }
        if (this.cols !== other.rows) {
            throw new Error('Number of columns of A must equal number of rows of B.');
        }
        const result = Array.from({ length: this.rows }, () => Array(other.cols).fill(0));
        for (let i = 0; i < this.rows; i++) {
            for (let k = 0; k < this.cols; k++) {
                const aik = this._data[i][k];
                for (let j = 0; j < other.cols; j++) {
                    result[i][j] += aik * other._data[k][j];
                }
            }
        }
        return new Matrix(result);
    }

    /**
     * Transpose the matrix.
     * @returns {Matrix}
     */
    transpose() {
        const result = Array.from({ length: this.cols }, () => Array(this.rows).fill(0));
        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                result[j][i] = this._data[i][j];
            }
        }
        return new Matrix(result);
    }

    /**
     * Compute the determinant using LU decomposition (Doolittle algorithm).
     * Works for square matrices.
     * @returns {number}
     */
    determinant() {
        if (this.rows !== this.cols) {
            throw new Error('Determinant is defined only for square matrices.');
        }
        const n = this.rows;
        const L = Array.from({ length: n }, () => Array(n).fill(0));
        const U = Array.from({ length: n }, () => Array(n).fill(0));
        const A = this.toArray();

        for (let i = 0; i < n; i++) {
            // Upper Triangular
            for (let k = i; k < n; k++) {
                let sum = 0;
                for (let j = 0; j < i; j++) {
                    sum += L[i][j] * U[j][k];
                }
                U[i][k] = A[i][k] - sum;
            }

            // Lower Triangular
            for (let k = i; k < n; k++) {
                if (i === k) {
                    L[i][i] = 1; // Diagonal as 1
                } else {
                    let sum = 0;
                    for (let j = 0; j < i; j++) {
                        sum += L[k][j] * U[j][i];
                    }
                    L[k][i] = (A[k][i] - sum) / U[i][i];
                }
            }
        }

        // Determinant is product of diagonal of U
        let det = 1;
        for (let i = 0; i < n; i++) {
            det *= U[i][i];
        }
        return det;
    }

    /**
     * Compute the inverse using Gauss-Jordan elimination.
     * @returns {Matrix}
     */
    inverse() {
        if (this.rows !== this.cols) {
            throw new Error('Inverse is defined only for square matrices.');
        }
        const n = this.rows;
        const A = this.toArray();
        const I = Matrix.identity(n)._data;

        // Augment A with identity matrix
        for (let i = 0; i < n; i++) {
            A[i] = A[i].concat(I[i]);
        }

        // Perform Gauss-Jordan
        for (let i = 0; i < n; i++) {
            // Find pivot
            let maxRow = i;
            for (let k = i + 1; k < n; k++) {
                if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) {
                    maxRow = k;
                }
            }
            if (Math.abs(A[maxRow][i]) < 1e-12) {
                throw new Error('Matrix is singular and cannot be inverted.');
            }
            // Swap rows
            [A[i], A[maxRow]] = [A[maxRow], A[i]];

            // Normalize pivot