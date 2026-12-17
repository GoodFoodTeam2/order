// DEV UNIQUEMENT : simule la notification du prestataire de paiement (PAYMENT_PROVIDER=fake).
import { parseArgs } from 'node:util';
import { uuidv7 } from '../src/common/uuid-v7';
import {
  FAKE_SIGNATURE_HEADER,
  FakeWebhookBody,
  FakeWebhookType,
  signFakeWebhook,
} from '../src/payments/providers/fake-payment.provider';

const RESULTS: Record<string, FakeWebhookType> = {
  accepted: 'payment.succeeded',
  refused: 'payment.failed',
  refunded: 'refund.succeeded',
};

const { values } = parseArgs({
  options: {
    payment: { type: 'string' },
    result: { type: 'string', default: 'accepted' },
    reason: { type: 'string' },
    url: {
      type: 'string',
      default: `http://localhost:${process.env.APP_EXPOSED_PORT ?? 3001}/v1/payments/webhook`,
    },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!values.payment) {
  fail(
    'Usage : npm run payment:simulate -- --payment <authorizationId fake_pi_...> [--result accepted|refused|refunded] [--reason "Carte refusée"]',
  );
}
const type = RESULTS[values.result];
if (!type) {
  fail(
    `Résultat inconnu : ${values.result} (${Object.keys(RESULTS).join(', ')})`,
  );
}

const body: FakeWebhookBody = {
  id: `fake_evt_${uuidv7()}`,
  type,
  providerPaymentId: values.payment,
  ...(values.reason ? { reason: values.reason } : {}),
};
const payload = JSON.stringify(body);

fetch(values.url, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    [FAKE_SIGNATURE_HEADER]: signFakeWebhook(
      payload,
      process.env.PAYMENT_WEBHOOK_SECRET ?? 'dev-webhook-secret',
    ),
  },
  body: payload,
})
  .then((response) => {
    console.log(`${type} → ${response.status} ${response.statusText}`);
    if (!response.ok) process.exitCode = 1;
  })
  .catch((error: Error) => fail(error.message));
