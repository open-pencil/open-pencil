/**
 * How many rows one insert carries: a PostgreSQL statement takes at most 65,535 parameters, one for
 * each column of each row, so however many rows a request brings go in a few statements.
 */
export const INSERT_BATCH = 500
