import { useState } from 'react';
import { gameApi } from '../api/gameApi.js';
import { ApiError } from '../api/http.js';
import { Button } from '../components/Button.jsx';
import { formatClock } from './tableView.js';
import { useSecondsLeft } from './TurnClock.jsx';

export function RebuyPanel({ code, playerId, rebuyAt }) {
  const seconds = useSecondsLeft(rebuyAt);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);

  async function getChips() {
    setStatus('claiming');
    setError(null);
    try {
      await gameApi.rebuy(code, playerId);
      setStatus('claimed');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t get chips. Try again.');
      setStatus('idle');
    }
  }

  // The next live update shows the new stack. Keep the button hidden while that update arrives.
  if (seconds === null || status === 'claimed') return null;

  return (
    <section className="panel row" aria-label="Get more table chips">
      <p>You’re out of table chips.</p>
      {seconds > 0 ? (
        <p className="muted" role="timer">
          Get 500 chips in <span className="tabular">{formatClock(seconds)}</span>
        </p>
      ) : (
        <Button variant="lime" onClick={getChips} disabled={status === 'claiming'}>
          {status === 'claiming' ? 'Getting chips…' : 'Get 500 chips'}
        </Button>
      )}
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
