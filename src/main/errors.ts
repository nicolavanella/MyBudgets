import type { ApiErrorCode } from '../shared/api';

/** Errore di dominio: ha un codice stabile che la UI può interpretare. */
export class DomainError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly field?: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export const validationError = (message: string, field?: string) =>
  new DomainError('VALIDATION', message, field);
export const notFoundError = (message: string) => new DomainError('NOT_FOUND', message);
export const inUseError = (message: string) => new DomainError('IN_USE', message);
