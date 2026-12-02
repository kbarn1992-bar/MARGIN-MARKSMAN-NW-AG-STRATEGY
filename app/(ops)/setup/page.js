import { config } from '../../../lib/runtime.js';
import { envStatus } from '../../../lib/config.js';
import { PROVIDERS } from '../../../lib/irrigation/adapters/index.js';
import TestButton from './test-button.js';
import { requireAdmin } from '../../../lib/session.js';
import { testAgworld, testIrrigation, testStorage } from './actions.js';

function EnvList({ names }) {
  return (
    <ul style={{ margin: '6px 0 10px', paddingLeft: 18 }}>
      {envStatus(names).map((e) => (
        <li key={e.name}>
          <code>{e.name}</code> <span className={`pill ${e.present ? 'ok' : 'warn'}`}>{e.present ? 'set' : 'missing'}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function Setup() {
  await requireAdmin();
  const cfg = config();
  const provider = cfg.irrigationProvider;
  const irrEnv = (PROVIDERS[provider]?.env || []).filter((n) => !n.includes('optional')).map((n) => n.split(' ')[0]);

  return (
    <>
      <h1>Client setup</h1>
      <p className="sub">
        Logins and keys are never typed into this page or stored in the database. They live in the server’s environment (
        <code>.env.local</code> or the host’s settings), which <code>npm run setup</code> writes for you. This page shows what is set and
        tests each connection.
      </p>

      <div className="card">
        <h2>1. Client profile</h2>
        {cfg.configured ? (
          <p>
            <b>{cfg.client.farmName}</b> {cfg.client.operator && `· ${cfg.client.operator}`} · time zone {cfg.client.timezone}
          </p>
        ) : (
          <p className="notice">
            No client profile yet. Run <code>npm run setup</code> on the server, or copy <code>config/client.config.example.json</code> to{' '}
            <code>config/client.config.json</code> and fill it in.
          </p>
        )}
        <p className="sub">
          Modules on:{' '}
          {Object.entries(cfg.modules)
            .filter(([, on]) => on)
            .map(([m]) => m)
            .join(', ') || 'none'}
        </p>
      </div>

      <div className="card">
        <h2>2. Storage module</h2>
        <p>
          Provider: <b>{cfg.storage.provider}</b>{' '}
          <span className="sub">
            (
            {cfg.storage.provider === 'supabase'
              ? 'hosted Postgres, apply supabase/migrations first'
              : `JSON files in ${cfg.storage.dataDir}`}
            )
          </span>
        </p>
        {cfg.storage.provider === 'supabase' && (
          <EnvList
            names={
              process.env.SUPABASE_SERVICE_ROLE_KEY
                ? ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
                : ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'FARMOS_DB_KEY']
            }
          />
        )}
        <TestButton action={testStorage} />
      </div>

      <div className="card">
        <h2>3. Irrigation</h2>
        <p>
          Provider: <b>{PROVIDERS[provider]?.label || 'none'}</b>{' '}
          <span className="sub">(IRRIGATION_PROVIDER = fieldnet, basestation, agsense or simulator)</span>
        </p>
        {irrEnv.length > 0 && <EnvList names={irrEnv} />}
        {provider !== 'none' && <TestButton action={testIrrigation} />}
        <p className="sub">Read-only: this app reads pivot status and plans schedules. It never starts, stops or changes a pivot.</p>
      </div>

      <div className="card">
        <h2>4. Agworld</h2>
        <p>
          Mode: <b>{cfg.integrationMode === 'agworld' ? 'Connected to Agworld' : 'Standalone'}</b>{' '}
          <span className="sub">(INTEGRATION_MODE = standalone or agworld)</span>
        </p>
        {cfg.integrationMode === 'agworld' && (
          <>
            <EnvList names={['AGWORLD_API_BASE', 'AGWORLD_API_TOKEN']} />
            <TestButton action={testAgworld} />
          </>
        )}
      </div>

      <div className="card">
        <h2>5. Security</h2>
        <EnvList names={['SESSION_SECRET', 'ADMIN_PASSWORD_HASH', 'APP_BASE_URL']} />
        <p className="sub">
          ADMIN_PASSWORD_HASH is only used for the very first sign-in (username <code>admin</code>). After that, people and passwords are
          managed on the <a href="/users">Users</a> page.
        </p>
        <p className="sub">Vendor bid links are built from APP_BASE_URL: {cfg.appBaseUrl}</p>
      </div>
    </>
  );
}
