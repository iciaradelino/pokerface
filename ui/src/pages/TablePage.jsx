import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { gameApi } from '../api/gameApi.js';
import { ApiError } from '../api/http.js';
import { playersApi } from '../api/playersApi.js';
import { playerColour } from '../components/Avatar.jsx';
import { BlindButton, ChipAmount, DealerButton, formatChips } from '../components/Chips.jsx';
import { Icon } from '../components/Icon.jsx';
import { Logo } from '../components/Logo.jsx';
import { CardSlot, PlayingCard } from '../components/PlayingCard.jsx';
import { normalizeCode } from '../tableCode.js';
import { ActionBar } from '../table/ActionBar.jsx';
import { HandRankingsPanel, useHandRankingsOpen } from '../table/HandRankings.jsx';
import { RebuyPanel } from '../table/RebuyPanel.jsx';
import {
  STAGE_LABELS,
  arrangeSeats,
  blindPlayers,
  potTotal,
  seatNote,
} from '../table/tableView.js';
import { TurnClock } from '../table/TurnClock.jsx';
import { useTableSocket } from '../table/useTableSocket.js';
import { isPlayerGone, usePlayer } from '../usePlayer.js';
import { turnFrom } from '../../gestures/detector.js';
import { GestureHold, GesturePanel } from '../../gestures/GesturePanel.jsx';
import { holdMsOf } from '../gestureSettings.js';
import { useGestures } from '../../gestures/useGestures.js';
import { VideoTile } from '../../video/VideoTile.jsx';
import { useVideo } from '../../video/useVideo.js';
import './TablePage.css';

// Where each spot sits, in % of the table area (x, y): `at` is the middle of the camera tile,
// on the rim of the oval so the tiles surround the felt; `bet` is where that seat's chips go,
// on the felt in front of it and clear of the board. Spot 0 is you, at the bottom; the rest go
// clockwise. Fewer seats use fewer, evenly spread spots.
const ME_SPOT = { at: [50, 84], bet: [35, 66] };
const LEFT = { at: [9, 50], bet: [26, 50] };
const RIGHT = { at: [91, 50], bet: [74, 50] };
const SPOTS = {
  2: [ME_SPOT, { at: [50, 14], bet: [50, 31] }],
  3: [ME_SPOT, { at: [28, 14], bet: [37, 31] }, { at: [72, 14], bet: [63, 31] }],
  4: [ME_SPOT, LEFT, { at: [50, 14], bet: [50, 31] }, RIGHT],
  5: [ME_SPOT, LEFT, { at: [30, 14], bet: [39, 31] }, { at: [70, 14], bet: [61, 31] }, RIGHT],
  6: [
    ME_SPOT,
    LEFT,
    { at: [30, 14], bet: [39, 31] },
    { at: [70, 14], bet: [61, 31] },
    RIGHT,
    { at: [80, 84], bet: [69, 66] },
  ],
};

// When to reload the play chips after a hand ends. The game service saves the hand
// and sends the results first, which takes well under the first wait when both services are up;
// the second catches a players service that was slow. If it was down, the game service retries
// within a minute, and the page reloads again when the window gets focus.
export const RESULTS_SYNC_MS = [2000, 10_000];

const spotsFor = (maxSeats) => SPOTS[maxSeats] ?? SPOTS[6];

/** The seats from GET /tables/:id in the shape of a "state" message, until the socket sends one. */
function stateFromTable(table) {
  return {
    type: 'state',
    handNumber: 0,
    stage: 'waiting',
    board: [],
    pots: [],
    dealer: null,
    currentPlayer: null,
    timerEndsAt: null,
    seats: table.seats.map((seat) => ({
      seat: seat.seatIndex,
      playerId: seat.playerId,
      name: seat.name,
      stack: seat.stack,
      bet: 0,
      status: 'waiting',
    })),
    result: null,
  };
}

export function TablePage() {
  const code = normalizeCode(useParams().code);
  const navigate = useNavigate();
  const { playerId, player, setPlayer, startOver } = usePlayer();
  const [table, setTable] = useState(null);
  const [returning, setReturning] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [dealing, setDealing] = useState(false); // changing how hands are dealt, or asking for one
  const [dealError, setDealError] = useState(null);
  const [savingShowCards, setSavingShowCards] = useState(false);
  // Only on this screen: turns my cards face down so someone sitting next to me cannot see them.
  const [cardsHidden, setCardsHidden] = useState(false);
  const [returnError, setReturnError] = useState(null);
  const [problem, setProblem] = useState(null); // notFound | notSeated | unavailable

  useEffect(() => {
    let active = true;
    gameApi
      .getTable(code)
      .then((data) => {
        if (!active) return;
        setTable(data);
        if (!data.seats.some((seat) => seat.playerId === playerId)) setProblem('notSeated');
      })
      .catch((err) => {
        if (!active) return;
        setProblem(err instanceof ApiError && err.status === 404 ? 'notFound' : 'unavailable');
      });
    return () => {
      active = false;
    };
  }, [code, playerId]);

  const {
    state: live,
    mine,
    connection,
    closeCode,
    send,
    onVideo,
  } = useTableSocket(code, playerId);

  // Reload the balance after a hand to give the game service time to send the results.
  const reloadBalance = useCallback(() => {
    playersApi
      .get(playerId)
      .then(setPlayer)
      .catch(() => {}); // keep the last balance; the next reload tries again
  }, [playerId, setPlayer]);

  // The last finished hand stays set while the next one is played, so the next hand starting
  // (about 5 s later when dealing is automatic) does not cancel the second reload.
  const [lastFinished, setLastFinished] = useState(null);
  if (live?.stage === 'complete' && live.handNumber !== lastFinished) {
    setLastFinished(live.handNumber);
  }
  useEffect(() => {
    if (lastFinished === null) return undefined;
    const timers = RESULTS_SYNC_MS.map((ms) => setTimeout(reloadBalance, ms));
    return () => timers.forEach(clearTimeout);
  }, [lastFinished, reloadBalance]);

  // Coming back to the window catches a result that arrived late, e.g. after the last hand.
  useEffect(() => {
    window.addEventListener('focus', reloadBalance);
    return () => window.removeEventListener('focus', reloadBalance);
  }, [reloadBalance]);

  // Video and sound between the players seated here (ui/video/). It goes player to player;
  // the game service only relays the signals. Nobody else at the table receives it.
  const video = useVideo({ playerId, send, onVideo });

  // Gestures (ui/gestures/, Ali). On unless the profile turned them off, or the player switches
  // them off here. They send the same actions as the buttons, which always work too.
  const [gesturesChoice, setGesturesChoice] = useState(null);
  // Whether the action buttons and the gestures guide are unfolded (null: not chosen yet).
  const [buttonsChoice, setButtonsChoice] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [rankingsOpen, setRankingsOpen] = useHandRankingsOpen();
  const [gestureSend, setGestureSend] = useState({ busy: false, error: null, turnKey: null });
  const myTurn = (mine?.legalActions?.length ?? 0) > 0 && live?.currentPlayer === playerId;
  const turnKey = `${live?.handNumber}-${live?.stage}-${live?.currentPlayer}-${mine?.minRaise}`;
  const gesturesEnabled =
    !problem && (gesturesChoice ?? (player ? player.gestureSettings?.enabled !== false : false));

  async function sendGesture(action, amount) {
    setGestureSend({ busy: true, error: null, turnKey });
    try {
      await gameApi.act(code, playerId, action, amount);
      setGestureSend({ busy: false, error: null, turnKey });
    } catch (err) {
      if (isPlayerGone(err)) return startOver();
      const error = err instanceof ApiError ? err.message : 'Tables unavailable';
      setGestureSend({ busy: false, error, turnKey });
    }
  }

  // One camera for the table: gestures read the video's picture instead of opening a second
  // camera, and wait while the video is still asking for it. Only without a video camera
  // (blocked or missing) do gestures try one of their own.
  const gestures = useGestures({
    enabled: gesturesEnabled && !video.cameraOff,
    stream: video.local,
    cameraPending: video.camera === 'asking',
    turn: gestureSend.busy ? null : turnFrom({ myTurn, mine, bigBlind: table?.bigBlind }),
    onFire: sendGesture,
    holdMs: holdMsOf(player),
  });

  // Not at this table yet (e.g. someone opened the link): the waiting room seats you first.
  if (problem === 'notSeated') return <Navigate to={`/tables/${code}`} replace />;
  if (problem) return <TableProblem code={code} problem={problem} />;
  // The server closed the socket for good: the table is gone, or you are no longer seated.
  if (connection === 'closed') {
    return <TableProblem code={code} problem={closeCode === 4403 ? 'notAtTable' : 'notFound'} />;
  }

  const state = live ?? (table ? stateFromTable(table) : null);
  const maxSeats = table?.maxSeats ?? 6;
  const pot = potTotal(state?.pots);
  const nameOf = (id) => state?.seats.find((seat) => seat.playerId === id)?.name ?? 'Someone';
  const stage = state?.stage ?? 'waiting';
  const handLabel =
    state && state.handNumber > 0
      ? `Hand #${state.handNumber} · ${STAGE_LABELS[stage]}`
      : 'No hand yet';

  const inHand = !['waiting', 'complete'].includes(stage);
  // The live state follows the host role when the host leaves; the table only has the creator.
  const isHost = (live?.host ?? table?.createdBy) === playerId;
  const outOfPlayers = live && !inHand && live.seats.filter((seat) => seat.stack > 0).length < 2;
  const rebuyAt = live?.seats.find((seat) => seat.playerId === playerId)?.rebuyAt;

  async function returnToRoom() {
    setReturning(true);
    setReturnError(null);
    try {
      await gameApi.pauseTable(code, playerId);
    } catch (err) {
      setReturnError(err instanceof ApiError ? err.message : 'Couldn’t return to the table lobby.');
      setReturning(false);
    }
  }

  // Tells the server first, so the seat is freed for everyone now (or folded and freed when the
  // hand ends) instead of a minute later when it notices the connection has gone.
  async function leaveTable() {
    setLeaving(true);
    try {
      await gameApi.leave(code, playerId);
    } catch {
      // Not seated any more, or the service is down: the disconnect timeout frees the seat.
    }
    navigate('/menu');
  }

  // With "manual" on, the next hand waits until someone presses Next hand.
  const manual = live?.autoNext === false;
  const canDeal = manual && !inHand && !outOfPlayers && !live?.paused;

  async function changeDealing(work) {
    setDealing(true);
    setDealError(null);
    try {
      await work();
    } catch (err) {
      if (isPlayerGone(err)) return startOver();
      setDealError(err instanceof ApiError ? err.message : 'Tables unavailable');
    }
    setDealing(false);
  }

  // Whether my cards are shown if I lose at showdown: my own setting, from my private message
  // (on by default). A winner always shows. Missing with an older game service: no button then.
  const showCards = mine?.showCards;
  async function toggleShowCards() {
    setSavingShowCards(true);
    setDealError(null);
    try {
      await gameApi.setShowCards(code, playerId, !showCards);
    } catch (err) {
      if (isPlayerGone(err)) return startOver();
      setDealError(err instanceof ApiError ? err.message : 'Tables unavailable');
    }
    setSavingShowCards(false);
  }

  if (live?.paused && !inHand) return <Navigate to={`/tables/${code}`} replace />;

  const blinds = inHand ? blindPlayers(state?.seats, state?.dealer) : {};
  // The buttons start folded away while gestures work, to make gestures the way to play. With
  // gestures off or no camera they start open, since they are the only way to act.
  const buttonsOpen = buttonsChoice ?? !['on', 'starting'].includes(gestures.status);

  return (
    <div className="table-page">
      <header className="table-bar">
        <div className="row table-bar__info">
          <Logo />
          <CopyCode code={code} />
          {table && (
            <span className="table-bar__pill tabular">
              Blinds {formatChips(table.smallBlind)} / {formatChips(table.bigBlind)}
            </span>
          )}
          <span className="table-bar__pill table-bar__hand">{handLabel}</span>
        </div>
        <div className="row table-bar__me">
          {player && (
            <span className="table-bar__pill table-bar__chips tabular">
              <span className="table-bar__chip" aria-hidden="true" />
              <strong>{formatChips(player.chips)}</strong>
              <span className="muted">play chips</span>
            </span>
          )}
          <button
            type="button"
            className="table-bar__btn table-bar__btn--icon table-bar__btn--toggle"
            onClick={() => setRankingsOpen(!rankingsOpen)}
            aria-pressed={rankingsOpen}
            aria-controls="hand-rankings"
            aria-label="Hand rankings"
            title={rankingsOpen ? 'Hide hand rankings' : 'Show hand rankings'}
          >
            <Icon name="cards" />
          </button>
          {video.hasMic && (
            <button
              type="button"
              className="table-bar__btn table-bar__btn--icon table-bar__btn--mute"
              onClick={video.toggleMic}
              aria-pressed={!video.micOn}
              aria-label={video.micOn ? 'Mute' : 'Unmute'}
              title={video.micOn ? 'Mute' : 'Unmute'}
            >
              <Icon name={video.micOn ? 'mic' : 'micOff'} />
            </button>
          )}
          {video.local && (
            <button
              type="button"
              className="table-bar__btn table-bar__btn--icon table-bar__btn--mute"
              onClick={() => {
                if (!video.cameraOff) setButtonsChoice(null);
                video.toggleCamera();
              }}
              aria-label="Turn off camera"
              aria-pressed={video.cameraOff}
              title={video.cameraOff ? 'Turn on camera' : 'Turn off camera'}
            >
              <Icon name={video.cameraOff ? 'cameraOff' : 'camera'} />
            </button>
          )}

          {typeof showCards === 'boolean' && (
            <button
              type="button"
              className="table-bar__btn table-bar__btn--toggle"
              aria-pressed={showCards}
              disabled={savingShowCards}
              title={
                showCards
                  ? 'If you lose at showdown, everyone sees your cards. Click to keep them hidden.'
                  : 'If you lose at showdown, your cards stay hidden. Click to show them.'
              }
              onClick={toggleShowCards}
            >
              Show cards
            </button>
          )}

          {isHost && live && (
            <button
              type="button"
              className="table-bar__btn table-bar__btn--toggle"
              aria-pressed={!manual}
              disabled={dealing}
              title={
                manual
                  ? 'Hands wait until a player presses Next hand. Click to deal them by themselves.'
                  : 'Hands are dealt by themselves. Click to wait for Next hand instead.'
              }
              onClick={() => changeDealing(() => gameApi.setAutoDeal(code, playerId, manual))}
            >
              Auto deal
            </button>
          )}
          {isHost && (
            <button
              type="button"
              className={`table-bar__btn${outOfPlayers ? ' table-bar__btn--lime' : ''}`}
              onClick={returnToRoom}
              disabled={returning || live?.paused}
              title="Finish this hand, then send everyone back to the table lobby"
            >
              {returning || live?.paused ? 'Returning…' : 'Back to lobby'}
            </button>
          )}
          <button type="button" className="table-bar__btn" onClick={leaveTable} disabled={leaving}>
            {leaving ? 'Leaving…' : 'Leave table'}
          </button>
        </div>
      </header>

      <main className="table-page__main">
        <div className="table-page__play">
          {connection !== 'open' && (
            <div className="banner" role="status">
              {connection === 'connecting'
                ? 'Connecting to the table…'
                : 'Connection lost. Reconnecting…'}
            </div>
          )}

          {live?.paused && inHand && (
            <div className="banner" role="status">
              Everyone will return to the table lobby after this hand.
            </div>
          )}

          {dealError && (
            <div className="banner" role="alert">
              {dealError}
            </div>
          )}

          {returnError && !live?.paused && (
            <div className="banner" role="alert">
              {returnError}
            </div>
          )}

          <section className="felt-wrap" aria-label="Table">
            {/* Tiles are biggest with few players and shrink a little as the table fills */}
            <div className={`felt felt--players-${Math.min(state?.seats.length ?? 0, 6)}`}>
              {/* The green oval; the seats sit around its rim */}
              <div className="felt__table" aria-hidden="true" />
              <span className="felt__brand" aria-hidden="true">
                POKERFACE
              </span>

              <div className="felt__centre">
                {/* The winner goes on top, where no tile covers it */}
                {state?.result && <Result result={state.result} nameOf={nameOf} me={playerId} />}
                {pot > 0 && (
                  <div className="felt__pot">
                    <ChipAmount amount={pot} label="Pot" />
                  </div>
                )}
                <div className="felt__board" aria-label="Board">
                  {Array.from({ length: 5 }, (_, i) =>
                    state?.board[i] ? (
                      // Mounts when dealt, so the deal-in animation plays once per card
                      <PlayingCard key={i} card={state.board[i]} size="md" className="deal-in" />
                    ) : (
                      <CardSlot key={i} size="md" />
                    ),
                  )}
                </div>
                {stage === 'waiting' && !outOfPlayers && (
                  <p className="felt__waiting">
                    {state && state.seats.length < 2
                      ? 'Waiting for at least 2 players'
                      : manual
                        ? 'Press Next hand when you are ready'
                        : 'The next hand starts soon'}
                  </p>
                )}
              </div>

              {state &&
                arrangeSeats(state.seats, maxSeats, playerId).map(({ spot, seat }) => (
                  <SeatSpot
                    key={spot}
                    position={spotsFor(maxSeats)[spot].at}
                    seat={seat}
                    code={code}
                    isMe={seat?.playerId === playerId}
                    colour={seat?.playerId === playerId && player ? player.avatar : seat?.playerId}
                    isDealer={seat !== null && seat.playerId === state.dealer}
                    blind={
                      (seat && seat.playerId === blinds.smallBlind && 'small') ||
                      (seat && seat.playerId === blinds.bigBlind && 'big') ||
                      null
                    }
                    won={winnings(state.result, seat?.playerId)}
                    hasCards={inHand && (seat?.status === 'active' || seat?.status === 'allin')}
                    note={
                      seat
                        ? seatNote(seat, {
                            currentPlayer: state.currentPlayer,
                            myPlayerId: playerId,
                          })
                        : ''
                    }
                    // Your own clock is in the action bar; the others show theirs on their seat.
                    timerEndsAt={
                      seat && seat.playerId !== playerId && seat.playerId === state.currentPlayer
                        ? state.timerEndsAt
                        : null
                    }
                    video={video}
                    gestures={seat?.playerId === playerId && video.local ? gestures : null}
                    holeCards={
                      seat?.playerId === playerId
                        ? mine?.holeCards
                        : state.result?.revealed?.[seat?.playerId]
                    }
                    cardsHidden={cardsHidden}
                    myHand={seat?.playerId === playerId ? mine?.hand : null}
                    onToggleCards={() => setCardsHidden((hidden) => !hidden)}
                  />
                ))}

              {/* Bets get their own layer on top of everything, so nothing ever covers a chip */}
              <div className="felt__bets">
                {state &&
                  arrangeSeats(state.seats, maxSeats, playerId).map(({ spot, seat }) => {
                    if (!seat || seat.bet <= 0) return null;
                    const [x, y] = spotsFor(maxSeats)[spot].bet;
                    return (
                      <span
                        key={spot}
                        className="seat__bet"
                        style={{ left: `${x}%`, top: `${y}%` }}
                      >
                        <ChipAmount amount={seat.bet} />
                      </span>
                    );
                  })}
              </div>
            </div>
          </section>

          {connection === 'open' && rebuyAt && (
            <RebuyPanel key={rebuyAt} code={code} playerId={playerId} rebuyAt={rebuyAt} />
          )}

          {outOfPlayers ? (
            <section className="panel table-end" aria-label="Match ended">
              <h2>Not enough players with chips</h2>
              <p className="muted">At least two players need chips to start another hand.</p>
            </section>
          ) : (
            <ActionBar
              key={`${state?.handNumber}-${stage}-${state?.currentPlayer}-${mine?.minRaise}`}
              code={code}
              playerId={playerId}
              state={state}
              mine={mine}
              pot={pot}
              bigBlind={table?.bigBlind ?? 1}
              waitingFor={state?.currentPlayer ? nameOf(state.currentPlayer) : null}
              onPlayerGone={startOver}
              open={buttonsOpen}
              onToggle={() => setButtonsChoice(!buttonsOpen)}
              nextHand={
                canDeal && state && state.seats.length >= 2
                  ? {
                      disabled: dealing,
                      onClick: () => changeDealing(() => gameApi.nextHand(code, playerId)),
                    }
                  : null
              }
            />
          )}
        </div>

        <aside className="table-page__side" aria-label="Gestures and hand rankings">
          <GesturePanel
            gestures={gestures}
            showPreview={!video.local}
            myTurn={myTurn}
            legal={myTurn ? mine.legalActions : null}
            toCall={mine?.toCall ?? 0}
            onToggle={video.cameraOff ? undefined : () => setGesturesChoice(!gesturesEnabled)}
            error={gestureSend.turnKey === turnKey ? gestureSend.error : null}
            guideOpen={guideOpen}
            onGuideToggle={() => setGuideOpen(!guideOpen)}
          />
          {rankingsOpen && (
            <HandRankingsPanel
              id="hand-rankings"
              onClose={() => setRankingsOpen(false)}
              current={cardsHidden ? null : mine?.handName}
            />
          )}
        </aside>
      </main>
    </div>
  );
}

function SeatSpot({
  position,
  seat,
  code,
  isMe,
  colour,
  isDealer,
  blind,
  won,
  hasCards,
  note,
  timerEndsAt,
  holeCards,
  cardsHidden = false,
  onToggleCards,
  myHand,
  video,
  gestures,
}) {
  const [x, y] = position;

  // Someone who left mid-hand keeps the seat until the hand ends, but it already looks empty.
  if (!seat || (seat.leaving && !isMe)) {
    return (
      <div className="seat seat--empty" style={{ left: `${x}%`, top: `${y}%` }}>
        <span className="seat__empty-title">Empty seat</span>
        <CopyInvite code={code} />
      </div>
    );
  }

  const classes = [
    'seat',
    isMe && 'seat--me',
    note === 'Your turn' || note === 'Thinking…' ? 'seat--acting' : '',
    seat.status === 'folded' && 'seat--folded',
    (isDealer || blind) && 'seat--marked',
    won > 0 && 'seat--winner',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <div
        className={classes}
        style={{ left: `${x}%`, top: `${y}%`, '--seat-colour': playerColour(colour) }}
        aria-label={`${isMe ? 'You' : seat.name}, ${formatChips(seat.stack)} chips${note ? `, ${note}` : ''}${seat.invested > 0 ? `, ${formatChips(seat.invested)} in this hand` : ''}`}
      >
        {holeCards?.length > 0 && (
          <div className={isMe ? 'seat__cards seat__cards--mine' : 'seat__cards'}>
            {holeCards.map((card) => (
              <PlayingCard
                key={card}
                card={isMe && cardsHidden ? null : card}
                size={isMe ? 'lg' : 'sm'}
                className="deal-in"
              />
            ))}
            {isMe && onToggleCards && (
              <button
                type="button"
                className="seat__hide-cards"
                aria-pressed={cardsHidden}
                aria-label={cardsHidden ? 'Show my cards' : 'Hide my cards'}
                title={
                  cardsHidden
                    ? 'Turn your cards face up again'
                    : 'Turn your cards face down so people near you cannot see them'
                }
                onClick={onToggleCards}
              >
                <Icon name={cardsHidden ? 'eyeOff' : 'eye'} size={18} />
              </button>
            )}
            {/* What I have so far, under my cards. Hidden with them, so nobody nearby reads it. */}
            {isMe && myHand && !cardsHidden && (
              <span className="seat__my-hand" title="Your best hand so far">
                {myHand}
              </span>
            )}
          </div>
        )}
        <div className="seat__frame">
          <div className="seat__tile">
            <VideoTile
              stream={isMe ? video.local : video.remotes[seat.playerId]?.stream}
              isMe={isMe}
              camera={video.camera}
              state={video.remotes[seat.playerId]?.state}
              media={video.remotes[seat.playerId]?.media}
              micOff={isMe && video.hasMic && !video.micOn}
              onRetry={video.retry}
            >
              <svg className="seat__silhouette" viewBox="0 0 120 90" aria-hidden="true">
                <circle cx="60" cy="34" r="16" />
                <path d="M26 90c0-20 15-32 34-32s34 12 34 32Z" />
              </svg>
            </VideoTile>
            {gestures?.status === 'on' && <GestureHold gestures={gestures} size={72} />}
            {/* Face-down cards in the corner of everyone else still in the hand */}
            {!isMe && hasCards && !holeCards?.length && (
              <span className="seat__backs" aria-hidden="true">
                <span />
                <span />
              </span>
            )}
            <span className="seat__strip">
              <span className="seat__name">{isMe ? 'You' : seat.name}</span>
              <span className="seat__stack tabular">{formatChips(seat.stack)}</span>
            </span>
          </div>
          {/* D, S and B coins on the tile's corner, above everything, so nothing covers them */}
          {(isDealer || blind) && (
            <span className="seat__markers">
              {isDealer && <DealerButton />}
              {blind && <BlindButton kind={blind} />}
            </span>
          )}
        </div>
        {won > 0 ? (
          <span className="seat__note seat__note--winner">Wins {formatChips(won)}</span>
        ) : (
          note && (
            <span className="seat__note">
              {note}
              <TurnClock timerEndsAt={timerEndsAt} />
            </span>
          )
        )}
        {seat.invested > 0 && (
          <span className="seat__invested tabular" title="Chips this player has put in this hand">
            In this hand {formatChips(seat.invested)}
          </span>
        )}
      </div>
    </>
  );
}

/** Chips a player won in the finished hand (0 when none, or no result yet). */
function winnings(result, playerId) {
  if (!result || !playerId) return 0;
  return result.winners
    .filter((winner) => winner.playerId === playerId)
    .reduce((sum, winner) => sum + winner.amount, 0);
}

function Result({ result, nameOf, me }) {
  return (
    <div className="felt__result" role="status">
      {result.winners.map((winner) => (
        <p key={`${winner.playerId}-${winner.amount}`}>
          <strong>{winner.playerId === me ? 'You win' : `${nameOf(winner.playerId)} wins`}</strong>{' '}
          {formatChips(winner.amount)}
          {winner.handName ? ` · ${winner.handDescription ?? winner.handName}` : ''}
        </p>
      ))}
    </div>
  );
}

function CopyInvite({ code }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/tables/${code}`;
  return (
    <button
      type="button"
      className="btn btn--lime seat__invite"
      onClick={() =>
        navigator.clipboard
          ?.writeText(link)
          .then(() => setCopied(true))
          .catch(() => window.prompt('Copy this invite link', link))
      }
    >
      {copied ? 'Link copied' : '+ Copy invite link'}
    </button>
  );
}

/** "Code K7QX2M" in the top bar; a click copies the code. */
function CopyCode({ code }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="table-bar__pill table-bar__code"
      title={copied ? 'Code copied' : 'Copy the table code'}
      onClick={() =>
        navigator.clipboard
          ?.writeText(code)
          .then(() => setCopied(true))
          .catch(() => {})
      }
    >
      <span>Code {code}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {copied ? (
          <path d="m5 12 5 5 9-10" />
        ) : (
          <>
            <rect x="8" y="8" width="12" height="12" rx="2.5" />
            <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
          </>
        )}
      </svg>
    </button>
  );
}

const PROBLEMS = {
  notFound: ['Table not found', 'This table doesn’t exist anymore.'],
  notAtTable: ['You’re not at this table', 'You left this table, or your seat was given up.'],
  unavailable: ['Tables unavailable', 'We couldn’t reach the game server. Try again in a moment.'],
};

function TableProblem({ code, problem }) {
  const [title, text] = PROBLEMS[problem];
  return (
    <main className="page stack" style={{ gap: 'var(--space-4)', paddingTop: 'var(--space-12)' }}>
      <p className="label">Table {code}</p>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <p>
        <Link to="/menu">Back to main menu</Link>
      </p>
    </main>
  );
}
