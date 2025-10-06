// https://drive.google.com/file/d/1Jgr3SvLEDgWl5Y6yEnjczLHnK7IXtwOD/view?usp=sharing


const path = require('path');
const express = require('express');
const http = require('http');
const socketio = require('socket.io');

const app = express();
// Serve static files from the "public" directory
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = socketio(server);

const PORT = 3000;

// In-memory storage for game instances
let waitingGame = null;
const games = {};
let gameCounter = 1;

// Helper to create an empty 10x10 board
function createEmptyBoard() {
  const board = Array(10).fill(null).map(() => Array(10).fill(null));
  return board;
}

// Helper to shuffle an array
function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

function createNewGame(gameId) {
  return {
    id: gameId,
    players: [],
    board: createEmptyBoard(),
    nextMonsterId: 1,
    currentTurnIndex: 0,
    turnOrder: [],
    currentSpawnUsed: false,
    movedThisTurn: new Set(),
    active: false
  };
}

function startGame(game) {
  game.active = true;
  game.turnOrder = game.players.map((_, idx) => idx);
  shuffle(game.turnOrder); 
  game.currentTurnIndex = 0;
  io.in(game.id).emit('gameStart', {
    gameId: game.id,
    players: game.players.map(p => ({ id: p.id, name: p.name, side: p.side })),
    board: game.board
  });
  const currentPlayer = game.players[game.turnOrder[0]];
  io.in(game.id).emit('turn', { playerId: currentPlayer.id });
}

function broadcastBoard(game) {
  io.in(game.id).emit('boardUpdate', { board: game.board });
}

function eliminatePlayer(game, playerIndex) {
  const player = game.players[playerIndex];
  player.eliminated = true;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      const cell = game.board[y][x];
      if (cell && cell.playerId === player.id) {
        game.board[y][x] = null;
      }
    }
  }
  io.in(game.id).emit('playerEliminated', { playerId: player.id, name: player.name });
}


function checkGameOver(game) {
  if (!game.active) return;
  const remainingPlayers = game.players.filter(p => !p.eliminated);
  if (remainingPlayers.length <= 1) {
    game.active = false;
    if (remainingPlayers.length === 1) {
      const winner = remainingPlayers[0];
      io.in(game.id).emit('gameOver', { winnerId: winner.id, winnerName: winner.name });
    } else {
      io.in(game.id).emit('gameOver', { winnerId: null, winnerName: null });
    }
  }
}

function handleSpawn(game, player, data) {
  const { type, x, y } = data;
  if (game.currentSpawnUsed) return; 
  const px = parseInt(x), py = parseInt(y);
  const side = player.side;
  const isEdgeCell = (
    (side === 'top' && py === 0) ||
    (side === 'bottom' && py === 9) ||
    (side === 'left' && px === 0) ||
    (side === 'right' && px === 9)
  );
  if (!isEdgeCell) return;
  if (game.board[py][px] !== null) return;
  if (!['vampire', 'werewolf', 'ghost'].includes(type)) return;
  const monsterId = game.nextMonsterId++;
  game.board[py][px] = { id: monsterId, playerId: player.id, type: type };
  game.currentSpawnUsed = true;
  broadcastBoard(game);
}

function handleMove(game, player, data) {
  const { from, to } = data;
  const fx = from.x, fy = from.y;
  const tx = to.x, ty = to.y;
  if (fx < 0 || fx > 9 || fy < 0 || fy > 9 || tx < 0 || tx > 9 || ty < 0 || ty > 9) return;
  const piece = game.board[fy][fx];
  if (!piece) return;                       
  if (piece.playerId !== player.id) return; 
  if (game.movedThisTurn.has(piece.id)) return;
  const dx = tx - fx;
  const dy = ty - fy;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  if (absDx === 0 && absDy === 0) return;

  const movingHorizVert = (fx === tx) || (fy === ty);
  const movingDiagonal = (absDx === absDy);
  if (!movingHorizVert && !movingDiagonal) {
    return;
  }

  if (movingDiagonal && (absDx > 2 || absDy > 2)) {
    return; 
  }

  if (movingHorizVert) {
    if (fy === ty) {
      const step = dx > 0 ? 1 : -1;
      for (let cx = fx + step; cx !== tx; cx += step) {
        const cell = game.board[fy][cx];
        if (cell && cell.playerId !== player.id) {
          return; 
        }
      }
    } else if (fx === tx) {
      // Vertical move
      const step = dy > 0 ? 1 : -1;
      for (let cy = fy + step; cy !== ty; cy += step) {
        const cell = game.board[cy][fx];
        if (cell && cell.playerId !== player.id) {
          return; 
        }
      }
    }
  }

  if (movingDiagonal) {
    if (absDx === 2) {
      const midX = fx + (dx > 0 ? 1 : -1);
      const midY = fy + (dy > 0 ? 1 : -1);
      const midCell = game.board[midY][midX];
      if (midCell && midCell.playerId !== player.id) {
        return; 
      }
    }
  }

  const targetCell = game.board[ty][tx];
  if (targetCell && targetCell.playerId === player.id) {
    return; 
  }


  game.board[fy][fx] = null;
  if (targetCell && targetCell.playerId !== player.id) {
    const attackerType = piece.type;
    const defenderType = targetCell.type;
    let attackerSurvives = true;
    let defenderSurvives = true;
    if (attackerType === defenderType) {
      attackerSurvives = false;
      defenderSurvives = false;
    } else if (
      (attackerType === 'vampire' && defenderType === 'werewolf') ||
      (attackerType === 'werewolf' && defenderType === 'vampire')
    ) {
      if (defenderType === 'werewolf') defenderSurvives = false;
      else attackerSurvives = false;
    } else if (
      (attackerType === 'werewolf' && defenderType === 'ghost') ||
      (attackerType === 'ghost' && defenderType === 'werewolf')
    ) {
      if (defenderType === 'ghost') defenderSurvives = false;
      else attackerSurvives = false;
    } else if (
      (attackerType === 'ghost' && defenderType === 'vampire') ||
      (attackerType === 'vampire' && defenderType === 'ghost')
    ) {
      if (defenderType === 'vampire') defenderSurvives = false;
      else attackerSurvives = false;
    }
    if (!defenderSurvives) {
      const defenderPlayerIndex = game.players.findIndex(p => p.id === targetCell.playerId);
      if (defenderPlayerIndex !== -1) {
        game.players[defenderPlayerIndex].monstersLost += 1;
      }
      game.board[ty][tx] = null;
    }
    if (!attackerSurvives) {
      const attackerPlayerIndex = game.players.findIndex(p => p.id === piece.playerId);
      if (attackerPlayerIndex !== -1) {
        game.players[attackerPlayerIndex].monstersLost += 1;
      }
    }
    if (attackerSurvives) {
      game.board[ty][tx] = { id: piece.id, playerId: piece.playerId, type: piece.type };
    }
    game.players.forEach((p, idx) => {
      if (!p.eliminated && p.monstersLost >= 10) {
        eliminatePlayer(game, idx);
      }
    });
    checkGameOver(game);
  } else {
    game.board[ty][tx] = { id: piece.id, playerId: piece.playerId, type: piece.type };
  }
  const movedPiece = game.board[ty][tx];
  if (movedPiece && movedPiece.playerId === player.id) {
    game.movedThisTurn.add(movedPiece.id);
  }
  broadcastBoard(game);
}

function handleEndTurn(game) {
  game.currentSpawnUsed = false;
  game.movedThisTurn.clear();

  let nextIndex = game.currentTurnIndex + 1;
  if (nextIndex >= game.turnOrder.length) {
    const activePlayers = game.players.filter(p => !p.eliminated);
    if (activePlayers.length > 0) {
      const counts = {};
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const cell = game.board[y][x];
          if (cell) {
            counts[cell.playerId] = (counts[cell.playerId] || 0) + 1;
          }
        }
      }
      let orderArr = activePlayers.map(p => {
        return { playerId: p.id, count: counts[p.id] || 0, index: game.players.indexOf(p) };
      });
      shuffle(orderArr); 
      orderArr.sort((a, b) => a.count - b.count);
      game.turnOrder = orderArr.map(obj => obj.index);
      game.currentTurnIndex = 0;
      nextIndex = 0;
    }
  }
  while (game.turnOrder.length > 0) {
    const playerIndex = game.turnOrder[nextIndex % game.turnOrder.length];
    const nextPlayer = game.players[playerIndex];
    if (!nextPlayer.eliminated) {
      game.currentTurnIndex = nextIndex % game.turnOrder.length;
      io.in(game.id).emit('turn', { playerId: nextPlayer.id });
      break;
    }
    nextIndex++;
    if (nextIndex >= game.turnOrder.length) {
      checkGameOver(game);
      return;
    }
  }
}

io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);
  let game, player;

  if (!waitingGame || waitingGame.players.length >= 4) {
    const gameId = `game${gameCounter++}`;
    game = createNewGame(gameId);
    games[gameId] = game;
    waitingGame = game;
  } else {
    game = waitingGame;
  }
  
  socket.join(game.id);  

  const sideOrder = ['top', 'right', 'bottom', 'left'];
  const playerIndex = game.players.length;
  const side = sideOrder[playerIndex];
  player = {
    id: socket.id,            
    name: `Player ${playerIndex + 1}`,  
    side: side,
    monstersLost: 0,
    eliminated: false
  };
  game.players.push(player);

  if (game.players.length === 4) {
    waitingGame = null;
    startGame(game);
  }

  socket.on('spawnMonster', (data) => {
    if (!game.active) return;
    const currentPlayerId = game.players[game.turnOrder[game.currentTurnIndex]].id;
    if (socket.id !== currentPlayerId) return;
    handleSpawn(game, player, data);
  });

  socket.on('moveMonster', (data) => {
    if (!game.active) return;
    const currentPlayerId = game.players[game.turnOrder[game.currentTurnIndex]].id;
    if (socket.id !== currentPlayerId) return;
    handleMove(game, player, data);
  });

  socket.on('endTurn', () => {
    if (!game.active) return;
    const currentPlayerId = game.players[game.turnOrder[game.currentTurnIndex]].id;
    if (socket.id !== currentPlayerId) return;
    handleEndTurn(game);
  });

  socket.on('disconnect', () => {
    console.log('Player disconnected:', socket.id);
    if (!game) return;
    const pIndex = game.players.findIndex(p => p.id === socket.id);
    if (pIndex !== -1 && !game.players[pIndex].eliminated) {
      eliminatePlayer(game, pIndex);
      checkGameOver(game);
      if (game.active && game.players[pIndex].id === game.players[game.turnOrder[game.currentTurnIndex]].id) {
        handleEndTurn(game);
      }
    }
    if (!game.active && waitingGame && waitingGame.id === game.id) {
      if (game.players.every(p => p.eliminated)) {
        waitingGame = null;
        delete games[game.id];
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
