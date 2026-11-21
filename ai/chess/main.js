function square(square, piece) {
    let moves = game.moves({square: square, verbose: true});

    if (moves.length === 0) return;

    for (let i = 0; i < moves.length; i++) {
        let $square = $("#board .square-" + moves[i].to);
        $square.css("background", "#2cff367b");
        
        if ($square.hasClass('black-3c85d')) {
            $square.css("background", "#125d157b");
        }
    }
}

function removeSquare(square, piece) {
    $("#board .square-55d63").css("background", "");
}

function onDragStart(source, piece) {
    if (
        !BotSession ||
        game.turn() !== "w" ||
        piece.search(/^w/) === -1 ||
        game.game_over()
    ) {
        return false;
    }
}

function onDrop(source, target) {
    removeSquare();

    if (!BotSession || game.turn() !== "w") {
        return "snapback";
    }

    const move = game.move({
        from: source,
        to: target,
        promotion: "q"
    });

    if (move === null) {
        return "snapback";
    }

    makeBotMove();
}

function onSnapEnd () {
    board.position(game.fen());
}

async function loadModel() {
    try {
        console.log("Загрузка ONNX модели PlanktonAI...");
        ort.env.wasm.numThreads = 1;

        BotSession = await ort.InferenceSession.create(MODEL_URL, {
            executionProviders: ["wasm"],
            externalData: [{
                path: "plankton.onnx.data",
                data: MODEL_DATA_URL
            }]
        });

        console.log("Модель успешно загружена");

    } catch (e) {
        alert("Ошибка загрузки модели");
        console.error("Ошибка загрузки модели:", e);
    }
}

function boardToTensor(fen) {
    const placement = fen.split(" ")[0];
    const result = [];

    for (const row of placement.split("/")) {
        for (const symbol of row) {
            if (symbol >= "1" && symbol <= "8") {
                for (let i = 0; i < Number(symbol); i++) {
                    result.push(0);
                }
            } else {
                const piece = pieceMap[symbol];
                result.push(piece);
            }
        }
    }

    const tensor = new BigInt64Array(64);
    for (let i = 0; i < 64; i++) {
        tensor[i] = BigInt(result[i]);
    }

    return tensor;
}

function contextToTensor(fen) {
    const parts = fen.split(" ");
    const turn = parts[1];
    const castling = parts[2];
    const halfmoveClock = Number(parts[4]);

    return new Float32Array([
        turn === "w" ? 1 : 0,
        turn === "b" ? 1 : 0,
        castling.includes("K") ? 1 : 0,
        castling.includes("Q") ? 1 : 0,
        castling.includes("k") ? 1 : 0,
        castling.includes("q") ? 1 : 0,
        halfmoveClock / 50
    ]);
}

async function chooseBotMove() {
    const legalMoves = game.moves({ verbose: true }).filter(move => !move.promotion || move.promotion === "q");

    if (legalMoves.length === 0) {
        return null;
    }

    const fen = game.fen();
    const feeds = {
        board: new ort.Tensor("int64", boardToTensor(fen), [1, 8, 8]),
        context: new ort.Tensor("float32", contextToTensor(fen), [1, 7])
    };

    const results = await BotSession.run(feeds);
    const outputName = BotSession.outputNames[0];
    const probabilities = results[outputName].data;

    let bestMove = null;
    let bestScore = -Infinity;

    for (const move of legalMoves) {
        const fromX = move.from.charCodeAt(0) - 97;
        const fromY = Number(move.from[1]) - 1;
        const toX = move.to.charCodeAt(0) - 97;
        const toY = Number(move.to[1]) - 1;

        const score =
            probabilities[fromX] +
            probabilities[8 + fromY] +
            probabilities[16 + toX] +
            probabilities[24 + toY];

        if (score > bestScore) {
            bestScore = score;
            bestMove = move;
        }
    }

    return bestMove;
}

async function makeBotMove() {
    const move = await chooseBotMove();

    if (!move) {
        alert("Конец игры");
        return;
    }

    const playedMove = {
        from: move.from,
        to: move.to
    };

    if (move.promotion) playedMove.promotion = move.promotion;

    game.move(playedMove);
    board.position(game.fen());
}

const config = {
    position: "start",
    draggable: true, 
    dropOffBoard: "snapback",
    pieceTheme: "./image/{piece}.png",
    onDragStart: onDragStart,
    onDrop: onDrop,
    onSnapEnd: onSnapEnd,
    onMouseoverSquare: square,
    onMouseoutSquare: removeSquare,
};
const pieceMap = {
    "P": 1, "N": 2, "B": 3, "R": 4, "Q": 5, "K": 6,
    "p": 7, "n": 8, "b": 9, "r": 10, "q": 11, "k": 12
};
const MODEL_URL = "https://cdn.jsdelivr.net/gh/Himer65/PlanktonAI@main/onnx_models/plankton.onnx";
const MODEL_DATA_URL = "https://cdn.jsdelivr.net/gh/Himer65/PlanktonAI@main/onnx_models/plankton.onnx.data";

let BotSession = undefined;
loadModel();
const board = Chessboard("board", config);
const game = new Chess();

$("#startButton").on("click", function startButton() {
    board.start();
    game.reset();
});