((game, audio) => {
  "use strict";

  const { modes, state } = game;
  const screen = document.querySelector("#screen");
  const art = document.querySelector("#art");
  let playingButton;

  function teamScoreLabel(team) {
    return "«" + team.name + "» · " + formatPoints(game.teamPoints(team));
  }

  function setScreen(kicker, title, copy, body, progress = false) {
    stopPlayback();
    const width = progress ? (state.index + 1) / game.songTotal() * 100 : 0;
    const songDetail = progress && state.phase !== "original" && state.phase !== "record-handoff";
    const intro = (progress ? '<div class="progress" aria-hidden="true"><i style="width:' + width + '%"></i></div>' : "") +
      '<p class="kicker">' + kicker + '</p>' + (progress ? '<p class="turn"></p>' : "") +
      '<h1 id="heading" tabindex="-1">' + title + '</h1>' +
      '<p class="copy">' + copy + '</p>';
    const content = state.phase === "board" ? '<div class="board-intro">' + intro + '</div>' +
      '<div class="board-content">' + body + '</div>' : intro + body;
    screen.innerHTML = content +
      (songDetail ? '<div class="take">' + actions(button("back-to-board", "← К списку песен")) + '</div>' : "") +
      '<p class="error" role="alert" hidden></p>';
    if (songDetail) on("back-to-board", backToBoard);
    const turn = screen.querySelector(".turn");
    if (turn) {
      if (state.phase === "original" || state.phase === "record-handoff") {
        const { name, team } = game.recordingPlayer();
        turn.textContent = (team ? "«" + team.name + "» · " : "") + "записывает " + name;
        return;
      }
      const { team, singer, repeater } = state.songs[state.index];
      const guesser = team ? "угадывает команда" : "угадывает " + repeater;
      const roles = {
        handoff: "следующий игрок — " + repeater, repeat: "повторяет " + repeater,
        guess: guesser, attempt: guesser, judge: "ответ проверяет " + singer,
        answer: "автор записи — " + singer
      };
      turn.textContent = team && state.phase === "answer" ? teamScoreLabel(team)
        : (team ? "«" + team.name + "» · " : "") + roles[state.phase];
    }
  }

  function button(id, label, style = "secondary") {
    return '<button type="button" class="' + style + '" id="' + id + '">' + label + '</button>';
  }

  function actions(...buttons) {
    return '<div class="actions">' + buttons.join("") + '</div>';
  }

  function on(id, callback) {
    screen.querySelector("#" + id).addEventListener("click", callback);
  }

  function showError(message) {
    const box = screen.querySelector(".error");
    box.hidden = !message;
    box.textContent = message;
  }

  function refreshScreen() {
    render();
    screen.querySelector("#heading").focus({ preventScroll: true });
  }

  function advance(phase, index = 0) {
    game.move(phase, index);
    refreshScreen();
  }

  function backToBoard() {
    const index = game.pauseSong(screen.querySelector("#guess")?.value);
    refreshScreen();
    screen.querySelector("#song-" + index).focus();
  }

  function openSong(index) {
    const draft = game.openSong(index);
    refreshScreen();
    if (draft !== undefined) screen.querySelector("#guess").value = draft;
    window.scrollTo(0, 0);
  }

  function songCountField() {
    return '<label class="field">Песен на игрока<input id="songs-per-player" type="number" inputmode="numeric" min="1" step="1" required value="' +
      state.perPlayer + '"></label>';
  }

  function readSongCount() {
    const count = screen.querySelector("#songs-per-player").valueAsNumber;
    if (!Number.isSafeInteger(count) || count < 1) {
      showError("Укажите целое число песен от 1.");
      return false;
    }
    return count;
  }

  function soloSetup() {
    setScreen(state.mode.label, "Настройте игру",
      "Сначала оба игрока запишут свои песни, затем по очереди будут угадывать записи друг друга.",
      '<form class="team-form" id="solo-form">' + songCountField() +
      '<div class="actions"><button class="primary" type="submit">К записи песен →</button>' +
      button("back", "На главную") + '</div></form>');
    on("back", () => advance("home"));
    screen.querySelector("#solo-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const perPlayer = readSongCount();
      if (!perPlayer) return;
      game.start({ perPlayer });
      refreshScreen();
    });
  }

  function teamSetup() {
    const options = Object.entries(modes).map(([id, mode]) => '<option value="' + id + '">' + mode.label + '</option>').join("");
    setScreen("Командная игра", "Соберите команды",
      "Нужно от двух команд и от двух игроков в каждой. В режиме «По частям на баллы» ранняя догадка приносит больше баллов.",
      '<form class="team-form" id="team-form">' +
        '<label class="field">Режим записи<select id="team-mode">' + options + '</select></label>' + songCountField() +
        '<div class="team-list"></div>' + actions(button("add-team", "+ Добавить команду")) +
        '<div class="actions"><button class="primary" type="submit">Начать соревнование →</button>' +
        button("back", "На главную") + '</div></form>');

    const list = screen.querySelector(".team-list");
    const form = screen.querySelector("#team-form");
    const mode = screen.querySelector("#team-mode");
    mode.value = Object.keys(modes).find((key) => modes[key] === state.mode);
    let teamNumber = 0;

    function refreshRemoveButtons(parent, selector) {
      const buttons = parent.querySelectorAll(selector);
      for (const control of buttons) control.disabled = buttons.length <= 2;
    }

    function addTeam(existing) {
      const number = ++teamNumber;
      const group = document.createElement("fieldset");
      group.className = "team";
      group.innerHTML = '<legend>Команда ' + number + '</legend>' +
        '<label class="field">Название<input class="team-name" maxlength="60" required autocomplete="off"></label>' +
        '<div class="players"></div><div class="actions">' +
        '<button class="secondary add-player" type="button">+ Добавить игрока</button>' +
        '<button class="secondary remove-team" type="button">Убрать команду</button></div>';
      list.append(group);
      const name = group.querySelector(".team-name");
      name.value = existing?.name ?? "Команда " + number;
      const players = group.querySelector(".players");

      function addPlayer(value = "") {
        const row = document.createElement("div");
        row.className = "player";
        row.innerHTML = '<label class="field">Имя игрока<input maxlength="60" required autocomplete="off"></label>' +
          '<button class="secondary remove-player" type="button" aria-label="Убрать игрока">Убрать</button>';
        players.append(row);
        const input = row.querySelector("input");
        input.value = value;
        row.querySelector("button").addEventListener("click", () => {
          row.remove();
          refreshRemoveButtons(players, ".remove-player");
          group.querySelector(".add-player").focus();
        });
        refreshRemoveButtons(players, ".remove-player");
        return input;
      }

      for (const playerName of existing?.players ?? ["", ""]) addPlayer(playerName);
      group.querySelector(".add-player").addEventListener("click", () => addPlayer().focus());
      group.querySelector(".remove-team").addEventListener("click", () => {
        group.remove();
        refreshRemoveButtons(list, ".remove-team");
        screen.querySelector("#add-team").focus();
      });
      refreshRemoveButtons(list, ".remove-team");
      return name;
    }

    for (const team of state.teams.length ? state.teams : [null, null]) addTeam(team);
    on("add-team", () => {
      const name = addTeam();
      name.focus();
      name.select();
    });
    on("back", () => {
      state.teams = [];
      advance("home");
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      for (const input of list.querySelectorAll("input")) {
        input.value = input.value.trim();
      }
      if (!form.reportValidity()) return;
      const perPlayer = readSongCount();
      if (!perPlayer) return;
      const teams = Array.from(list.children, (group) => ({
        name: group.querySelector(".team-name").value,
        players: Array.from(group.querySelectorAll(".players input"), (input) => input.value)
      }));
      game.start({ teams, perPlayer, mode: modes[mode.value] });
      refreshScreen();
    });
  }

  function recordScreen() {
    const original = state.phase === "original";
    const { seconds, parts, staged } = state.mode;
    const inParts = !original && parts > 1;
    const lastPart = state.part + 1 === parts;
    const takeSeconds = original ? seconds : seconds / parts;
    const initialTime = "00:" + String(takeSeconds).padStart(2, "0");
    const progress = (state.index + 1) + " / " + game.songTotal();
    const playerSong = state.index % state.perPlayer;
    const titleField = original
      ? '<label class="field">Название песни<input id="title" maxlength="160" autocomplete="off" placeholder="Например, название и исполнитель"></label>'
      : actions(button("source", inParts ? "▶ Слушать эту часть" : "▶ Слушать задом наперёд"));
    const saveLabel = !inParts ? "Сохранить →" : staged || lastPart ? "К угадыванию →" : "Следующая часть →";
    setScreen(original ? "Этап 1 · Песня игрока " + (playerSong + 1) + " / " + state.perPlayer
      : "Этап 2 · Песня " + progress,
      original ? "Спой песню" : inParts ? "Часть " + (state.part + 1) + " из " + parts : "Повтори на слух",
      original ? "Выбери новую песню и спой до " + takeSeconds + " секунд. Остальные игроки пока не слушают."
        : inParts ? "Послушай эту часть задом наперёд и повтори её. На дубль есть до " + takeSeconds + " секунд."
        : "Послушай фрагмент и спой то, что услышал. Можно слушать сколько угодно.",
      titleField + '<div class="take"><span class="counter" id="timer">' + initialTime + '</span>' +
        actions(button("record", "● Записать", "primary"), button("preview", "▶ Мой дубль"), button("save", saveLabel, "primary")) + '</div>',
      true);

    const recordButton = screen.querySelector("#record");
    const previewButton = screen.querySelector("#preview");
    const saveButton = screen.querySelector("#save");
    const titleInput = screen.querySelector("#title");
    const sourceButton = screen.querySelector("#source");
    const backButton = screen.querySelector("#back-to-board");
    const timer = screen.querySelector("#timer");
    let recording;
    let previousTake;
    let pending = false;

    if (titleInput) {
      titleInput.value = state.title;
      titleInput.addEventListener("input", () => {
        state.title = titleInput.value;
        refresh();
      });
    }
    if (sourceButton) on("source", () => play(state.songs[state.index].sources[state.part], sourceButton));

    function refresh() {
      recordButton.disabled = pending;
      previewButton.disabled = pending || !!recording || !state.take;
      saveButton.disabled = previewButton.disabled || (original && !state.title.trim());
      if (sourceButton) sourceButton.disabled = pending || !!recording;
      if (backButton) backButton.disabled = pending || !!recording;
    }

    function finish(buffer, error) {
      pending = false;
      recording = undefined;
      state.take = buffer || previousTake;
      timer.classList.remove("live");
      timer.textContent = state.take ? state.take.duration.toFixed(1).replace(".", ",") + " с" : initialTime;
      recordButton.textContent = state.take ? "● Перепеть" : "● Записать";
      showError(error || "");
      refresh();
    }

    on("record", async () => {
      if (recording) {
        recordButton.textContent = "Обработка…";
        pending = true;
        refresh();
        recording.stop();
        return;
      }
      stopPlayback();
      showError("");
      previousTake = state.take;
      pending = true;
      recordButton.textContent = audio.hasMicrophone() ? "Подготовка записи…" : "Доступ к микрофону…";
      refresh();
      try {
        recording = await audio.startRecording(takeSeconds, (seconds) => {
          timer.classList.add("live");
          timer.textContent = "● 00:" + String(seconds).padStart(2, "0");
        }, finish);
        pending = false;
        recordButton.textContent = "■ Остановить";
        refresh();
      } catch (error) {
        finish(null, audio.microphoneError(error));
      }
    });

    on("preview", () => play(state.take, previewButton));
    on("save", () => {
      if (original) game.saveOriginal();
      else game.saveRepeat();
      refreshScreen();
    });
    finish(state.take);
  }

  function stagedGuess(progress) {
    const song = state.songs[state.index];
    const points = state.mode.parts - state.part;
    const stage = " · Часть " + (state.part + 1) + " из " + state.mode.parts;
    const last = points === 1;
    const skipLabel = last ? "Открыть ответ →" : "Следующая часть →";

    function resolve(correct) {
      game.resolveAttempt(correct);
      refreshScreen();
    }

    if (state.phase === "judge") {
      setScreen("Проверка · " + progress + stage, "Ответ верный?",
        "Тот, кто загадал песню, подтверждает догадку. Если ответ неверный, название песни пока остаётся скрытым.",
        '<p class="answer" id="attempt-text"></p>' + actions(
          button("correct", "Верно · +" + points + " →", "primary"),
          button("incorrect", last ? "Неверно · открыть ответ →" : "Неверно · следующая часть →")), true);
      screen.querySelector("#attempt-text").textContent = song.guess;
      on("correct", () => resolve(true));
      on("incorrect", () => resolve(false));
      return;
    }

    setScreen("Угадывание · " + progress + stage, "Узнаёте мелодию?",
      "Послушайте результат из всех записанных частей. Можно ответить сейчас или продолжить.",
      actions(button("result", "▶ Слушать результат", "primary")) +
      '<p class="potential">За верный ответ <strong>+' + formatPoints(points) + '</strong></p>' +
      '<form id="guess-form" class="take"><label class="field">Ваша догадка<input id="guess" maxlength="160" autocomplete="off" required></label>' +
      '<div class="actions"><button type="submit" class="primary">Проверить догадку →</button>' +
      button("skip-attempt", skipLabel) + '</div></form>', true);
    on("result", () => play(song.result, screen.querySelector("#result")));
    on("skip-attempt", () => resolve(false));
    screen.querySelector("#guess-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const input = screen.querySelector("#guess");
      input.value = input.value.trim();
      if (!input.reportValidity()) return;
      game.submitGuess(input.value);
      refreshScreen();
    });
  }

  function pointWord(count) {
    const lastDigit = count % 10;
    const teens = count % 100 >= 11 && count % 100 <= 14;
    return !teens && lastDigit === 1 ? "балл" : !teens && lastDigit >= 2 && lastDigit <= 4 ? "балла" : "баллов";
  }

  function formatPoints(count) {
    return count + " " + pointWord(count);
  }

  function render() {
    const progress = (state.index + 1) + " / " + game.songTotal();
    const teams = state.teams.length;
    screen.closest(".studio").classList.toggle("is-board", state.phase === "board");
    document.querySelector("#game-format").textContent = teams || state.phase === "team-setup"
      ? "Командная игра" : "Для двоих и команд";
    switch (state.phase) {
      case "home":
        setScreen("Новогодняя игра", "Караоке<br><span>наоборот.</span>",
          "Спойте песню, повторите её задом наперёд и угадайте оригинал. В режиме на баллы чем раньше ответ, тем выше счёт.",
          actions(...Object.entries(modes).map(([id, mode]) => button(id, mode.label, id === "classic" ? "primary" : "secondary")),
            button("team-game", "Командная игра →")));
        for (const [id, mode] of Object.entries(modes)) {
          on(id, () => {
            state.mode = mode;
            advance("solo-setup");
          });
        }
        on("team-game", () => advance("team-setup"));
        break;
      case "solo-setup":
        soloSetup();
        break;
      case "team-setup":
        teamSetup();
        break;
      case "original":
      case "repeat":
        recordScreen();
        break;
      case "record-handoff":
        setScreen("Этап 1 · Смена игрока", "Передай устройство",
          "Предыдущий игрок закончил запись. Теперь очередь следующего.",
          actions(button("next", "К записи →", "primary")), true);
        on("next", () => advance("original", state.index));
        break;
      case "board":
        renderBoard();
        break;
      case "handoff": {
        const { parts } = state.mode;
        setScreen("Этап 2 · Песня " + progress, "Передай устройство",
          parts > 1
            ? "Следующий игрок послушает запись задом наперёд и повторит её по частям."
            : "Следующий игрок послушает запись задом наперёд и попробует её повторить.",
          actions(button("next", "К повтору →", "primary")), true);
        on("next", () => {
          game.beginRepeat();
          refreshScreen();
        });
        break;
      }
      case "attempt":
      case "judge":
        stagedGuess(progress);
        break;
      case "guess": {
        const song = state.songs[state.index];
        setScreen("Угадывание · " + progress, "Узнаёте мелодию?",
          state.mode.parts > 1
            ? "Все четыре дубля склеены и перевёрнуты. Послушайте, что получилось, и попробуйте назвать песню."
            : "Включите дубль второго игрока после реверса и попробуйте назвать песню.",
          actions(button("result", "▶ Слушать фрагмент", "primary")) +
          '<form id="guess-form" class="take"><label class="field">Ваша догадка<input id="guess" maxlength="160" autocomplete="off" placeholder="Можно оставить пустым"></label>' +
          '<button class="primary" type="submit">Открыть ответ →</button></form>', true);
        on("result", () => play(song.result, screen.querySelector("#result")));
        screen.querySelector("#guess-form").addEventListener("submit", (event) => {
          event.preventDefault();
          game.submitGuess(screen.querySelector("#guess").value.trim());
          refreshScreen();
        });
        break;
      }
      case "answer": {
        const song = state.songs[state.index];
        const max = game.maxSongPoints();
        const scores = Array.from({ length: max + 1 }, (_, points) =>
          '<option value="' + points + '">' + formatPoints(points) + '</option>').join("");
        setScreen("Ответ · " + progress, "Загаданная песня",
          "Сравните обе версии. Если ответ засчитан, выставьте баллы вручную.",
          '<p class="answer" id="answer"></p><p class="guess" id="your-guess"></p>' +
          actions(button("original", "▶ Оригинал"), button("result", "▶ После реверса")) +
          '<label class="field take">Баллы за песню<select id="song-score">' + scores + '</select></label>', true);
        screen.querySelector("#answer").textContent = song.title;
        screen.querySelector("#your-guess").textContent = song.guess ? "Ваша догадка — " + song.guess : "Догадка пропущена";
        on("original", () => play(song.original, screen.querySelector("#original")));
        on("result", () => play(song.result, screen.querySelector("#result")));
        const score = screen.querySelector("#song-score");
        score.value = String(song.points);
        score.addEventListener("change", () => {
          game.setSongScore(Number(score.value));
          if (song.team) screen.querySelector(".turn").textContent = teamScoreLabel(song.team);
        });
        break;
      }
    }
  }

  function renderBoard() {
    const teams = state.teams.length > 0;
    const opened = state.songs.filter((song) => song.revealed).length;
    const done = opened === state.songs.length;
    const groups = game.boardGroups();
    const results = done ? '<div class="take">' + actions(button("restart", "Сыграть заново →", "primary"),
      button("change-mode", teams ? "Настроить команды" : "Сменить режим")) + '</div>' : "";
    setScreen("Угадывание · Открыто " + opened + " из " + state.songs.length,
      done ? "Итоги игры" : "Табло игры",
      done ? "Откройте любую песню, чтобы переслушать запись или изменить баллы."
        : "Выберите любую песню. Можно вернуться к списку и продолжить позже.",
      (done ? '<p id="winner"></p>' : "") + '<div class="board"></div>' + results);

    const board = screen.querySelector(".board");
    for (const group of groups) {
      const column = document.createElement("section");
      column.className = "board-group";
      column.innerHTML = '<div class="board-head"><h2></h2>' +
        '<div class="board-score"><strong></strong><span></span></div></div>' +
        '<progress class="score-progress"></progress><div class="board-roster"></div>';
      column.querySelector("h2").textContent = group.name;
      column.querySelector(".board-score strong").textContent = group.points;
      column.querySelector(".board-score span").textContent = pointWord(group.points);
      const progress = column.querySelector("progress");
      progress.max = group.limit;
      progress.value = group.points;
      progress.setAttribute("aria-label", group.name + " · Баллы от максимума");
      const rosterList = column.querySelector(".board-roster");
      for (const player of group.players) {
        const roster = document.createElement("div");
        roster.className = "board-player";
        roster.innerHTML = (teams ? "<h3></h3>" : "") + '<ul class="song-list"></ul>';
        if (teams) roster.querySelector("h3").textContent = player.name;
        const list = roster.querySelector("ul");
        for (const { song, index } of player.entries) {
          const row = document.createElement("li");
          row.innerHTML = '<button type="button" class="secondary song-row" id="song-' + index +
            '"><span class="song-name"></span><span class="song-status"></span></button>';
          row.querySelector(".song-name").textContent = "Песня " + (song.number + 1) + (song.revealed ? " · " + song.title : "");
          const status = row.querySelector(".song-status");
          status.textContent = song.revealed ? formatPoints(song.points) : song.resume ? "В процессе" : "→";
          status.classList.toggle("is-scored", song.revealed && song.points > 0);
          status.classList.toggle("is-new", !song.revealed && !song.resume);
          if (status.classList.contains("is-new")) status.setAttribute("aria-hidden", "true");
          row.querySelector("button").addEventListener("click", () => openSong(index));
          list.append(row);
        }
        rosterList.append(roster);
      }
      board.append(column);
    }
    if (done) {
      const result = screen.querySelector("#winner");
      if (teams) {
        const winners = game.winningGroups(groups);
        result.textContent = (winners.length === 1 ? "Победитель — " : "Ничья — ") +
          winners.map((group) => "«" + group.name + "»").join(", ");
      } else {
        result.textContent = "Общий счёт — " + game.pointsFor(state.songs) + " из " + game.scoreLimit() + ".";
      }
      on("restart", () => {
        game.start();
        refreshScreen();
      });
      on("change-mode", () => {
        state.songs = [];
        advance(teams ? "team-setup" : "home");
      });
    }
  }

  function resetPlaybackControls() {
    if (playingButton) {
      playingButton.textContent = playingButton.dataset.playLabel;
      playingButton = undefined;
    }
    art.classList.remove("is-playing");
  }

  function stopPlayback() {
    audio.stopPlayback();
    resetPlaybackControls();
  }

  async function play(buffer, control) {
    if (playingButton === control) {
      stopPlayback();
      return;
    }
    resetPlaybackControls();
    showError("");
    try {
      if (!await audio.play(buffer, resetPlaybackControls)) return;
      playingButton = control;
      control.dataset.playLabel = control.textContent;
      control.textContent = "■ Остановить";
      art.classList.add("is-playing");
    } catch {
      showError("Не удалось воспроизвести запись. Попробуйте ещё раз.");
    }
  }

  render();
})(KaraokeGame, KaraokeAudio);
