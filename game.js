const KaraokeGame = ((audio) => {
  "use strict";

  const modes = {
    classic: { label: "Обычный · 10 с", seconds: 10, parts: 1 },
    parts: { label: "По частям · 20 с", seconds: 20, parts: 4 },
    staged: { label: "По частям на баллы · 20 с", seconds: 20, parts: 4, staged: true }
  };

  const state = {
    phase: "home", mode: modes.classic, perPlayer: 1, index: 0, part: 0,
    teams: [], recorders: [], songs: [], take: null, title: ""
  };

  function recordingPlayer() {
    return state.recorders[Math.floor(state.index / state.perPlayer)];
  }

  function songTotal() {
    return state.recorders.length * state.perPlayer;
  }

  function scoreLimit(team) {
    const songs = team ? team.players.length * state.perPlayer : songTotal();
    return songs * maxSongPoints();
  }

  function maxSongPoints() {
    return state.mode.staged ? state.mode.parts : 1;
  }

  function pointsFor(songs) {
    return songs.reduce((total, song) => total + (song.points ?? 0), 0);
  }

  function move(phase, index = 0, part = 0, take = null) {
    state.phase = phase;
    state.index = index;
    state.part = part;
    state.take = take;
    state.title = "";
    if (phase === "answer") {
      const song = state.songs[index];
      song.revealed = true;
      song.points ??= 0;
    }
  }

  function start({ mode = state.mode, teams = state.teams, perPlayer = state.perPlayer } = {}) {
    Object.assign(state, { mode, teams, perPlayer, songs: [] });
    const groups = teams.length ? teams : [{ players: ["Игрок 1", "Игрок 2"] }];
    state.recorders = groups.flatMap((group) => group.players.map((name, position) => ({
      name, position, players: group.players, team: teams.length ? group : null
    })));
    move("original");
  }

  function openSong(index) {
    const song = state.songs[index];
    const resume = song.resume;
    song.resume = undefined;
    if (song.revealed) move("answer", index);
    else move(resume?.phase ?? "handoff", index, resume?.part, resume?.take);
    return resume?.draft;
  }

  function pauseSong(draft) {
    const { phase, index, part, take } = state;
    const song = state.songs[index];
    if (!song.revealed) song.resume = { phase, part, take, draft };
    move("board");
    return index;
  }

  function saveOriginal() {
    const number = state.index % state.perPlayer;
    const { name, position, players, team } = recordingPlayer();
    const repeater = players[(position + 1 + number % (players.length - 1)) % players.length];
    state.songs.push({
      title: state.title.trim(),
      original: state.take,
      number,
      position,
      singer: name,
      repeater,
      team
    });
    const next = state.index + 1;
    if (next === songTotal()) {
      state.songs.sort((a, b) => a.number - b.number || a.position - b.position);
      move("board");
    } else {
      move(next % state.perPlayer === 0 ? "record-handoff" : "original", next);
    }
  }

  function beginRepeat() {
    const song = state.songs[state.index];
    const backward = audio.reverseBuffer(song.original);
    const { parts } = state.mode;
    song.sources = parts === 1 ? [backward] : audio.splitBuffer(backward, parts);
    song.takes = [];
    move("repeat", state.index);
  }

  function saveRepeat() {
    const song = state.songs[state.index];
    const { parts, staged } = state.mode;
    song.takes.push(state.take);
    if (!staged && state.part + 1 < parts) {
      move("repeat", state.index, state.part + 1);
      return;
    }
    const combined = song.takes.length === 1 ? state.take : audio.joinBuffers(song.takes);
    song.result = audio.reverseBuffer(combined);
    if (staged) {
      move("attempt", state.index, state.part);
      return;
    }
    song.sources = [];
    song.takes = [];
    move("guess", state.index);
  }

  function submitGuess(guess) {
    state.songs[state.index].guess = guess;
    move(state.mode.staged ? "judge" : "answer", state.index, state.part);
  }

  function resolveAttempt(correct) {
    const points = state.mode.parts - state.part;
    if (!correct && points > 1) {
      move("repeat", state.index, state.part + 1);
      return;
    }
    const song = state.songs[state.index];
    setSongScore(correct ? points : 0);
    song.sources = [];
    song.takes = [];
    move("answer", state.index, state.part);
  }

  function setSongScore(points) {
    state.songs[state.index].points = points;
  }

  function teamPoints(team) {
    return pointsFor(state.songs.filter((song) => song.team === team));
  }

  function boardGroups() {
    const entries = state.songs.map((song, index) => ({ song, index }));
    const groups = state.teams.length
      ? state.teams.map((team) => ({
        name: team.name, limit: scoreLimit(team), recorders: state.recorders.filter((recorder) => recorder.team === team)
      }))
      : state.recorders.map((recorder) => ({
        name: recorder.name, limit: scoreLimit() / state.recorders.length, recorders: [recorder]
      }));
    return groups.map(({ name, limit, recorders }) => {
      const players = recorders.map((recorder) => ({
        name: recorder.name,
        entries: entries.filter(({ song }) => song.team === recorder.team && song.position === recorder.position)
      }));
      const points = pointsFor(players.flatMap((player) => player.entries.map(({ song }) => song)));
      return { name, limit, players, points };
    });
  }

  function winningGroups(groups) {
    const compare = (a, b) => b.points * a.limit - a.points * b.limit;
    const ranking = [...groups].sort(compare);
    return ranking.filter((group) => compare(group, ranking[0]) === 0);
  }

  return {
    modes, state, move, start, recordingPlayer, songTotal, scoreLimit, maxSongPoints, setSongScore, pointsFor, teamPoints,
    openSong, pauseSong, saveOriginal, beginRepeat, saveRepeat, submitGuess, resolveAttempt, boardGroups, winningGroups
  };
})(KaraokeAudio);
