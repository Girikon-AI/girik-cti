import type { Auth } from '../core/auth';
import type { HttpTransport } from '../core/transport';

/** Base class for all resource namespaces. */
export abstract class Resource {
  constructor(
    protected readonly http: HttpTransport,
    protected readonly session: Auth,
  ) {}
}
