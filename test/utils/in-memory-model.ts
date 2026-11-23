/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment --
   double de test volontairement non typé : les génériques de Mongoose font exploser tsc */
import { createConnection, Model, Schema } from 'mongoose';

type Doc = Record<string, unknown>;
type Filter = Record<string, unknown>;

function getPath(doc: Doc, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value == null ? undefined : (value as Record<string, unknown>)[key],
      doc,
    );
}

function setPath(doc: Doc, path: string, value: unknown): void {
  const keys = path.split('.');
  const last = keys.pop()!;
  let target = doc;
  for (const key of keys) {
    target[key] ??= {};
    target = target[key] as Doc;
  }
  target[last] = value;
}

/** Copie profonde qui conserve les dates (structuredClone change leur « realm » sous Jest). */
function deepClone<T>(value: T): T {
  if (value instanceof Date) {
    return new Date(value.getTime()) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => deepClone(item)) as T;
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, deepClone(item)]),
    ) as T;
  }
  return value;
}

function compare(a: unknown, b: unknown): number {
  const left = a instanceof Date ? a.getTime() : (a as number);
  const right = b instanceof Date ? b.getTime() : (b as number);
  return left < right ? -1 : left > right ? 1 : 0;
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (
    condition !== null &&
    typeof condition === 'object' &&
    !(condition instanceof Date) &&
    Object.keys(condition).some((key) => key.startsWith('$'))
  ) {
    return Object.entries(condition).every(([operator, operand]) => {
      switch (operator) {
        case '$in':
          return (operand as unknown[]).some((item) =>
            matchesCondition(value, item),
          );
        case '$ne':
          return !matchesCondition(value, operand);
        case '$lt':
          return value != null && compare(value, operand) < 0;
        case '$lte':
          return value != null && compare(value, operand) <= 0;
        case '$gt':
          return value != null && compare(value, operand) > 0;
        case '$gte':
          return value != null && compare(value, operand) >= 0;
        case '$exists':
          return (value !== undefined) === operand;
        default:
          throw new Error(
            `Opérateur non géré par le double de test : ${operator}`,
          );
      }
    });
  }
  if (condition === null) {
    return value == null;
  }
  if (condition instanceof Date) {
    return value instanceof Date && value.getTime() === condition.getTime();
  }
  return value === condition;
}

export function matches(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$or') {
      return (condition as Filter[]).some((sub) => matches(doc, sub));
    }
    if (key === '$and') {
      return (condition as Filter[]).every((sub) => matches(doc, sub));
    }
    return matchesCondition(getPath(doc, key), condition);
  });
}

function applyUpdate(doc: Doc, update: Doc): void {
  const operators = Object.keys(update).some((key) => key.startsWith('$'))
    ? update
    : { $set: update };
  for (const [operator, fields] of Object.entries(operators)) {
    for (const [path, value] of Object.entries(fields as Doc)) {
      if (operator === '$set') {
        setPath(doc, path, value);
      } else if (operator === '$inc') {
        setPath(
          doc,
          path,
          ((getPath(doc, path) as number) ?? 0) + (value as number),
        );
      } else if (operator === '$push') {
        const list = (getPath(doc, path) as unknown[]) ?? [];
        setPath(doc, path, [...list, value]);
      } else {
        throw new Error(
          `Opérateur non géré par le double de test : ${operator}`,
        );
      }
    }
  }
  doc.updatedAt = new Date();
}

/** Requête chaînable minimale : `.session()`, `.sort()`, `.skip()`, `.limit()`, `.lean()`, `.exec()`. */
class FakeQuery<T> implements PromiseLike<T> {
  private sortSpec?: Record<string, 1 | -1>;
  private skipCount?: number;
  private limitCount?: number;
  private asLean = false;

  constructor(
    private readonly run: (options: {
      sort?: Record<string, 1 | -1>;
      skip?: number;
      limit?: number;
      lean: boolean;
    }) => T,
  ) {}

  session(): this {
    return this;
  }
  sort(spec: Record<string, 1 | -1>): this {
    this.sortSpec = spec;
    return this;
  }
  skip(count: number): this {
    this.skipCount = count;
    return this;
  }
  limit(count: number): this {
    this.limitCount = count;
    return this;
  }
  lean<R = T>(): FakeQuery<R> {
    this.asLean = true;
    return this as unknown as FakeQuery<R>;
  }
  exec(): Promise<T> {
    return Promise.resolve().then(() =>
      this.run({
        sort: this.sortSpec,
        skip: this.skipCount,
        limit: this.limitCount,
        lean: this.asLean,
      }),
    );
  }
  then<R1 = T, R2 = never>(
    onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.exec().then(onFulfilled, onRejected);
  }
}

/**
 * Modèle Mongoose réel (schéma, valeurs par défaut, validation, `toObject`) branché
 * sur un stockage en mémoire, pour tester les services sans base de données.
 * Ne gère que les filtres et mises à jour utilisés par le service ; il ne remplace
 * pas les tests e2e sur une vraie base.
 */
export function createInMemoryModel<T>(name: string, schema: Schema) {
  const connection = createConnection();
  // Typage volontairement lâche en interne : les génériques de Mongoose font exploser tsc
  const model: Model<any> = connection.model(name, schema);
  const store = new Map<string, Doc>();
  const clone = (doc: Doc) => deepClone(doc);
  const hydrate = (doc: Doc) => model.hydrate(clone(doc));

  const select = (
    filter: Filter,
    options: {
      sort?: Record<string, 1 | -1>;
      skip?: number;
      limit?: number;
    } = {},
  ) => {
    let docs = [...store.values()].filter((doc) => matches(doc, filter));
    if (options.sort) {
      const entries = Object.entries(options.sort);
      docs = docs.sort((a, b) => {
        for (const [path, direction] of entries) {
          const order = compare(getPath(a, path), getPath(b, path));
          if (order !== 0) return order * direction;
        }
        return 0;
      });
    }
    const start = options.skip ?? 0;
    return docs.slice(start, options.limit ? start + options.limit : undefined);
  };

  async function persist(this: {
    validate(): Promise<void>;
    toObject(): unknown;
  }) {
    await this.validate();
    const now = new Date();
    const self = this as unknown as Doc;
    self.createdAt ??= now;
    self.updatedAt = now;
    store.set(String(self._id), this.toObject() as Doc);
    return this;
  }

  jest.spyOn(model.prototype, 'save').mockImplementation(persist);

  jest.spyOn(model, 'create').mockImplementation((async (docs: unknown) => {
    const list = Array.isArray(docs) ? docs : [docs];
    const created: unknown[] = [];
    for (const doc of list) {
      const instance = new model(doc);
      await persist.call(instance);
      created.push(instance);
    }
    return Array.isArray(docs) ? created : created[0];
  }) as never);

  jest.spyOn(model, 'findOne').mockImplementation(
    ((filter: Filter = {}) =>
      new FakeQuery(({ lean, sort }) => {
        const [doc] = select(filter, { sort, limit: 1 });
        if (!doc) return null;
        return lean ? clone(doc) : hydrate(doc);
      })) as never,
  );

  jest
    .spyOn(model, 'findById')
    .mockImplementation(((id: string) => model.findOne({ _id: id })) as never);

  jest
    .spyOn(model, 'find')
    .mockImplementation(
      ((filter: Filter = {}) =>
        new FakeQuery(({ lean, sort, skip, limit }) =>
          select(filter, { sort, skip, limit }).map((doc) =>
            lean ? clone(doc) : hydrate(doc),
          ),
        )) as never,
    );

  jest.spyOn(model, 'findOneAndUpdate').mockImplementation(
    ((
      filter: Filter,
      update: Doc,
      options: {
        new?: boolean;
        returnDocument?: 'after' | 'before';
        sort?: Record<string, 1 | -1>;
      } = {},
    ) =>
      new FakeQuery(({ lean, sort }) => {
        const [doc] = select(filter, { sort: sort ?? options.sort, limit: 1 });
        if (!doc) return null;
        const before = clone(doc);
        applyUpdate(doc, update);
        const result =
          options.new || options.returnDocument === 'after' ? doc : before;
        return lean ? clone(result) : hydrate(result);
      })) as never,
  );

  jest.spyOn(model, 'updateOne').mockImplementation(
    ((filter: Filter, update: Doc) =>
      new FakeQuery(() => {
        const [doc] = select(filter, { limit: 1 });
        if (doc) applyUpdate(doc, update);
        return { matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 };
      })) as never,
  );

  jest
    .spyOn(model, 'countDocuments')
    .mockImplementation(
      ((filter: Filter = {}) =>
        new FakeQuery(() => select(filter).length)) as never,
    );

  jest.spyOn(model, 'exists').mockImplementation(
    ((filter: Filter) =>
      new FakeQuery(() => {
        const [doc] = select(filter, { limit: 1 });
        return doc ? { _id: doc._id } : null;
      })) as never,
  );

  return {
    model: model as unknown as Model<T>,
    store,
    /** Documents enregistrés, sous forme d'objets simples. */
    all: () => [...store.values()].map(clone),
  };
}

/** Connexion simulée : la transaction exécute simplement le callback. */
export function createFakeConnection() {
  const session = { id: 'test-session' };
  return {
    session,
    transaction: jest.fn(<R>(callback: (s: unknown) => Promise<R>) =>
      callback(session),
    ),
  };
}
