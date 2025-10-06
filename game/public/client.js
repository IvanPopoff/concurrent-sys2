const socket = io();


const statusDiv = document.getElementById('status');
const statsDiv = document.getElementById('stats');
const boardTable = document.getElementById('board');
const spawnSelect = document.getElementById('spawnType');
const spawnBtn = document.getElementById('spawnBtn');
const endTurnBtn = document.getElementById('endTurnBtn');

for (let y = 0; y < 10; y++) {
  const row = document.createElement('tr');
  for (let x = 0; x < 10; x++) {
    const cell = document.createElement('td');
    cell.id = `cell-${x}-${y}`;
    cell.className = 'cell';
    cell.addEventListener('click', () => handleCellClick(x, y));
    row.appendChild(cell);
  }
  boardTable.appendChild(row);
}

let myPlayerId = null;
let playersInfo = {};    
let currentBoard = [];   
let currentTurnPlayer = null;  
let spawnMode = false;   
let spawnType = null;    
let selectedMoveFrom = null; 

if (!localStorage.getItem('gamesPlayed')) {
  localStorage.setItem('gamesPlayed', '0');
  localStorage.setItem('wins', '0');
  localStorage.setItem('losses', '0');
}

function updateStatsDisplay() {
  const games = localStorage.getItem('gamesPlayed') || 0;
  const wins = localStorage.getItem('wins') || 0;
  const losses = localStorage.getItem('losses') || 0;
  statsDiv.textContent = `Games: ${games} | Wins: ${wins} | Losses: ${losses}`;
}

updateStatsDisplay();

function handleCellClick(x, y) {
  if (currentTurnPlayer !== myPlayerId) {
    return; 
  }
  const cellData = currentBoard[y][x];
  if (spawnMode && spawnType) {
    const mySide = playersInfo[myPlayerId].side;
    const onMyEdge = 
      (mySide === 'top' && y === 0) ||
      (mySide === 'bottom' && y === 9) ||
      (mySide === 'left' && x === 0) ||
      (mySide === 'right' && x === 9);
    if (!onMyEdge) {
      statusDiv.textContent = "You must spawn on your edge of the board.";
      return;
    }
    if (cellData !== null) {
      statusDiv.textContent = "That cell is occupied. Choose an empty cell.";
      return;
    }
    socket.emit('spawnMonster', { type: spawnType, x: x, y: y });
    spawnMode = false;
    spawnType = null;
    statusDiv.textContent = "Spawned a monster! You can move your monsters or end turn.";
    return;
  }

  if (!selectedMoveFrom) {
    if (cellData && cellData.playerId === myPlayerId) {
      selectedMoveFrom = { x: x, y: y };
      const cellElem = document.getElementById(`cell-${x}-${y}`);
      cellElem.classList.add('selected');
      statusDiv.textContent = "Selected a monster to move. Choose a destination.";
    }
  } else {
    if (cellData && cellData.playerId === myPlayerId) {
      const prevCell = document.getElementById(`cell-${selectedMoveFrom.x}-${selectedMoveFrom.y}`);
      prevCell.classList.remove('selected');
      selectedMoveFrom = { x: x, y: y };
      const newCell = document.getElementById(`cell-${x}-${y}`);
      newCell.classList.add('selected');
      statusDiv.textContent = "Selected a different monster to move. Choose a destination.";
      return;
    }
    const from = { x: selectedMoveFrom.x, y: selectedMoveFrom.y };
    const to = { x: x, y: y };
    socket.emit('moveMonster', { from: from, to: to });
    const origCellElem = document.getElementById(`cell-${from.x}-${from.y}`);
    if (origCellElem) origCellElem.classList.remove('selected');
    selectedMoveFrom = null;
  }
}

socket.on('connect', () => {
  myPlayerId = socket.id;
});

socket.on('gameStart', (data) => {
  playersInfo = {};
  data.players.forEach(p => {
    playersInfo[p.id] = { name: p.name, side: p.side };
  });
  currentBoard = data.board;
  updateBoardUI(currentBoard);
  const me = playersInfo[myPlayerId];
  if (me) {
    statusDiv.textContent = `Game started! You are ${me.name} (${me.side} side).`;
  } else {
    statusDiv.textContent = "Game started!";
  }
});


socket.on('turn', (data) => {
  currentTurnPlayer = data.playerId;
  if (currentTurnPlayer === myPlayerId) {
    statusDiv.textContent = "🔵 Your turn! You may spawn or move monsters.";
    spawnBtn.disabled = false;
    endTurnBtn.disabled = false;
  } else {
    const pname = playersInfo[data.playerId]?.name || "Another player";
    statusDiv.textContent = `Waiting for ${pname}'s turn...`;
    spawnMode = false;
    spawnType = null;
    selectedMoveFrom = null;
    spawnBtn.disabled = true;
    endTurnBtn.disabled = true;
  }
});

socket.on('boardUpdate', (data) => {
  currentBoard = data.board;
  updateBoardUI(currentBoard);
});


socket.on('playerEliminated', (data) => {
  if (data.playerId === myPlayerId) {
    statusDiv.textContent = "You have been eliminated!";
  } else {
    statusDiv.textContent = `${data.name} has been eliminated!`;
  }
});


socket.on('gameOver', (data) => {
  let message;
  spawnBtn.disabled = true;
  endTurnBtn.disabled = true;
  if (!data.winnerId) {
    message = "Game Over: It's a draw or all players eliminated.";
  } else if (data.winnerId === myPlayerId) {
    message = "🏆 Game Over: You WIN! 🏆";
  } else {
    message = `Game Over: ${data.winnerName} wins.`;
  }
  statusDiv.textContent = message;
  let games = parseInt(localStorage.getItem('gamesPlayed') || '0');
  let wins = parseInt(localStorage.getItem('wins') || '0');
  let losses = parseInt(localStorage.getItem('losses') || '0');
  games += 1;
  if (data.winnerId === myPlayerId) {
    wins += 1;
  } else {
    if (data.winnerId) {
      losses += 1;
    }
  }
  localStorage.setItem('gamesPlayed', games.toString());
  localStorage.setItem('wins', wins.toString());
  localStorage.setItem('losses', losses.toString());
  updateStatsDisplay();
});


function updateBoardUI(board) {
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      const cellElem = document.getElementById(`cell-${x}-${y}`);
      const cellData = board[y][x];
      if (cellData) {
        let symbol;
        switch(cellData.type) {
          case 'vampire':  symbol = 'V'; break;
          case 'werewolf': symbol = 'W'; break;
          case 'ghost':    symbol = 'G'; break;
        }
        cellElem.textContent = symbol;
        const side = playersInfo[cellData.playerId]?.side;
        cellElem.className = 'cell'; 
        if (side) {
          cellElem.classList.add(`player-${side}`);
        }
      } else {
        cellElem.textContent = '';
        cellElem.className = 'cell';
      }
    }
  }
}


spawnBtn.addEventListener('click', () => {
  if (currentTurnPlayer !== myPlayerId) return;
  spawnMode = true;
  spawnType = spawnSelect.value;
  statusDiv.textContent = `Choose a cell on the ${playersInfo[myPlayerId].side} edge to spawn a ${spawnType}.`;
});

endTurnBtn.addEventListener('click', () => {
  if (currentTurnPlayer !== myPlayerId) return;
  socket.emit('endTurn');
});