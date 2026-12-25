document.addEventListener('DOMContentLoaded', () => {

    const canvas = document.getElementById('gameCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const actionBtn = document.getElementById('actionBtn');
    const multiplierValue = document.getElementById('multiplierValue');
    const startOverlay = document.getElementById('startOverlay');
    const crashOverlay = document.getElementById('crashOverlay');
    const engineOverlay = document.getElementById('engineOverlay');
    const winOverlay = document.getElementById('winOverlay');
    const timerDisplay = document.getElementById('gameTimer');
    const betInput = document.getElementById('betInput');

    let isPlaying = false;
    let currentMultiplier = 0.00;
    let startTime = 0;
    let gameLoop = null;
    let speed = 5;
    let distance = 0;

    // --- НАСТРОЙКИ ---
    const MULTIPLIER_GROWTH = 1.00 / 600;
    const BASE_CRASH_CHANCE = 0.002;
    let currentCrashChance = BASE_CRASH_CHANCE;

    const ROAD_WIDTH = 800;
    const CAR_WIDTH = 80;
    const CAR_HEIGHT = 140;

    // Создаем объекты картинок
    const playerCarImage = new Image();
    playerCarImage.src = '/games/games/kalina_rush/img/Kalina.png';

    const enemyCarImage = new Image();
    enemyCarImage.src = '/games/games/kalina_rush/img/BMW.png';

    playerCarImage.onload = () => { if (!isPlaying) draw(); };
    enemyCarImage.onload = () => { if (!isPlaying) draw(); };

    const LANES = [ROAD_WIDTH * 0.25, ROAD_WIDTH * 0.5, ROAD_WIDTH * 0.75];

    let playerCar = {
        x: LANES[1],
        y: canvas.height - CAR_HEIGHT - 20,
        targetX: LANES[1],
        laneIndex: 1
    };

    let enemyCars = [];
    let enemySpawnTimer = 0;
    let laneChangeTimer = 0;
    const ENEMY_SPAWN_RATE = 150;

    // ===== УПРАВЛЕНИЕ СТАВКОЙ =====
    const btnMinus = document.getElementById('btnMinus');
    const btnPlus = document.getElementById('btnPlus');
    const displayBet = document.getElementById('displayBet');
    const quickBetBtns = document.querySelectorAll('.quick-bets button');

    const MIN_BET = 100;
    const BET_STEP = 50;

    // Текущий баланс (из balance.js)
    function getCurrentBalance() {
        if (typeof getBalance === 'function') return getBalance();
        return 0;
    }

    function updateBetUI() {
        let bet = parseInt(betInput.value, 10);
        if (isNaN(bet) || bet < MIN_BET) bet = MIN_BET;

        betInput.value = bet;
        if (displayBet) displayBet.textContent = bet + ' ₽';

        quickBetBtns.forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.dataset.bet, 10) === bet);
        });

        updatePlayButtonState();
    }

    // ===== БЛОКИРОВКА КНОПКИ «НАЧАТЬ ЗАЕЗД» =====
    function updatePlayButtonState() {
        if (!actionBtn) return;

        // Если игра уже идёт — кнопка всегда активна (она сейчас «ЗАБРАТЬ»)
        if (isPlaying) {
            actionBtn.disabled = false;
            actionBtn.style.opacity = '';
            actionBtn.style.cursor = '';
            return;
        }

        const bet = parseInt(betInput.value, 10);

        if (isNaN(bet) || bet < MIN_BET) {
            actionBtn.disabled = true;
            actionBtn.textContent = 'Неверная ставка';
            actionBtn.style.opacity = '0.5';
            actionBtn.style.cursor = 'not-allowed';
            return;
        }

        if (bet > getCurrentBalance()) {
            actionBtn.disabled = true;
            actionBtn.textContent = 'Недостаточно средств';
            actionBtn.style.opacity = '0.5';
            actionBtn.style.cursor = 'not-allowed';
            return;
        }

        actionBtn.disabled = false;
        actionBtn.textContent = 'НАЧАТЬ ЗАЕЗД';
        actionBtn.style.opacity = '';
        actionBtn.style.cursor = '';
    }

    if (btnMinus) {
        btnMinus.addEventListener('click', () => {
            if (isPlaying) return;
            let bet = parseInt(betInput.value, 10) || MIN_BET;
            bet = Math.max(MIN_BET, bet - BET_STEP);
            betInput.value = bet;
            updateBetUI();
        });
    }

    if (btnPlus) {
        btnPlus.addEventListener('click', () => {
            if (isPlaying) return;
            let bet = parseInt(betInput.value, 10) || MIN_BET;
            bet = bet + BET_STEP;
            betInput.value = bet;
            updateBetUI();
        });
    }

    quickBetBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (isPlaying) return;
            const value = parseInt(btn.dataset.bet, 10);
            if (!isNaN(value)) {
                betInput.value = value;
                updateBetUI();
            }
        });
    });

    if (betInput) {
        betInput.addEventListener('input', () => {
            let bet = parseInt(betInput.value, 10);
            if (!isNaN(bet) && bet >= MIN_BET && displayBet) {
                displayBet.textContent = bet + ' ₽';
            }
            updatePlayButtonState();
        });

        betInput.addEventListener('blur', () => {
            updateBetUI();
        });
    }

    // ===== Отрисовка =====
    function draw() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Дорога
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#444';
        ctx.fillRect(canvas.width * 0.1, 0, 4, canvas.height);
        ctx.fillRect(canvas.width * 0.9 - 4, 0, 4, canvas.height);

        ctx.fillStyle = '#444';
        let lineOffset = (distance * speed) % 80;
        for (let i = -80; i < canvas.height; i += 80) {
            ctx.fillRect(canvas.width * 0.375, i + lineOffset, 4, 40);
            ctx.fillRect(canvas.width * 0.625, i + lineOffset, 4, 40);
        }

        // Враги (BMW)
        enemyCars.forEach(car => {
            if (enemyCarImage.complete && enemyCarImage.naturalWidth !== 0) {
                ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
                ctx.shadowBlur = 10;
                ctx.shadowOffsetY = 5;

                ctx.save();
                ctx.translate(car.x, car.y + CAR_HEIGHT);
                ctx.scale(1, -1);
                ctx.drawImage(enemyCarImage, -CAR_WIDTH/2, 0, CAR_WIDTH, CAR_HEIGHT);
                ctx.restore();

                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
                ctx.shadowOffsetY = 0;
            } else {
                ctx.fillStyle = '#ff3333';
                ctx.beginPath();
                ctx.roundRect(car.x - CAR_WIDTH/2, car.y, CAR_WIDTH, CAR_HEIGHT, 10);
                ctx.fill();
            }
        });

        // Наша машина (Калина)
        ctx.beginPath();
        playerCar.x += (playerCar.targetX - playerCar.x) * 0.1;

        if (playerCarImage.complete && playerCarImage.naturalWidth !== 0) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
            ctx.shadowBlur = 15;
            ctx.shadowOffsetY = 8;

            ctx.drawImage(playerCarImage, playerCar.x - CAR_WIDTH/2, playerCar.y, CAR_WIDTH, CAR_HEIGHT);

            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
        } else {
            ctx.fillStyle = '#e0e0e0';
            ctx.beginPath();
            ctx.roundRect(playerCar.x - CAR_WIDTH/2, playerCar.y, CAR_WIDTH, CAR_HEIGHT, 10);
            ctx.fill();
        }
    }

    // ===== Логика =====
    function update() {
        if (!isPlaying) return;

        distance += 1;
        currentMultiplier += MULTIPLIER_GROWTH;

        if (currentMultiplier > 2.0) {
            currentCrashChance = BASE_CRASH_CHANCE + ((currentMultiplier - 2.0) * 0.002);
        }

        if (currentMultiplier >= 20.0) {
            currentMultiplier = 20.0;
            cashout();
            return;
        }

        multiplierValue.textContent = 'x' + currentMultiplier.toFixed(2);
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        timerDisplay.textContent = elapsed + ' сек';
        speed = 5 + (distance / 4000);

        // Автопилот
        laneChangeTimer++;
        if (laneChangeTimer > 90 && Math.random() < 0.2) {
            laneChangeTimer = 0;
            let newLane = Math.floor(Math.random() * LANES.length);
            if (newLane !== playerCar.laneIndex) {
                playerCar.laneIndex = newLane;
                playerCar.targetX = LANES[newLane];
            }
        }

        // Столкновения
        for (let i = enemyCars.length - 1; i >= 0; i--) {
            let car = enemyCars[i];
            car.y += speed;

            if (
                playerCar.x - CAR_WIDTH/2 < car.x + CAR_WIDTH/2 &&
                playerCar.x + CAR_WIDTH/2 > car.x - CAR_WIDTH/2 &&
                playerCar.y < car.y + CAR_HEIGHT &&
                playerCar.y + CAR_HEIGHT > car.y
            ) {
                crashGame();
                return;
            }

            if (car.y > canvas.height) {
                enemyCars.splice(i, 1);
            }
        }

        enemySpawnTimer++;
        if (enemySpawnTimer > ENEMY_SPAWN_RATE) {
            spawnEnemy();
            enemySpawnTimer = 0;
        }

        if (Math.random() < (currentCrashChance / 60)) {
            engineStall();
            return;
        }

        draw();
        gameLoop = requestAnimationFrame(update);
    }

    function spawnEnemy() {
        const lane = LANES[Math.floor(Math.random() * LANES.length)];
        enemyCars.push({ x: lane, y: -CAR_HEIGHT - 50 });
    }

    // ===== СТАРТ ИГРЫ =====
    function startGame() {
        if (isPlaying) return;

        const bet = Number(betInput.value);

        if (typeof canAfford === 'function' && !canAfford(bet)) {
            updatePlayButtonState();
            return;
        }
        if (bet < MIN_BET) {
            updatePlayButtonState();
            return;
        }

        if (typeof addBalance === 'function') {
            addBalance(-bet, 'game:kalina:bet');
        }

        isPlaying = true;
        currentMultiplier = 0.00;
        currentCrashChance = BASE_CRASH_CHANCE;
        distance = 0;
        speed = 5;
        enemyCars = [];
        enemySpawnTimer = 0;
        laneChangeTimer = 0;

        multiplierValue.textContent = 'x0.00';
        multiplierValue.style.color = '#d4ff00';
        startOverlay.style.display = 'none';
        crashOverlay.style.display = 'none';
        engineOverlay.style.display = 'none';
        winOverlay.style.display = 'none';

        actionBtn.textContent = 'ЗАБРАТЬ';
        actionBtn.classList.add('cashout');
        actionBtn.disabled = false;
        actionBtn.style.opacity = '';
        actionBtn.style.cursor = '';

        playerCar.laneIndex = 1;
        playerCar.x = LANES[1];
        playerCar.targetX = LANES[1];
        playerCar.y = canvas.height - CAR_HEIGHT - 20;

        startTime = Date.now();
        update();
    }

    function crashGame() {
        isPlaying = false;
        cancelAnimationFrame(gameLoop);
        multiplierValue.style.color = '#ff3333';
        crashOverlay.style.display = 'block';
        actionBtn.textContent = 'ЕЩЕ РАЗ';
        actionBtn.classList.remove('cashout');
        updatePlayButtonState();
        draw();
    }

    function engineStall() {
        isPlaying = false;
        cancelAnimationFrame(gameLoop);
        multiplierValue.style.color = '#999';
        engineOverlay.style.display = 'block';
        actionBtn.textContent = 'ЕЩЕ РАЗ';
        actionBtn.classList.remove('cashout');
        updatePlayButtonState();
        draw();
    }

    // ===== ЗАБРАТЬ ВЫИГРЫШ =====
    function cashout() {
        if (!isPlaying) return;

        isPlaying = false;
        cancelAnimationFrame(gameLoop);

        multiplierValue.style.color = '#fff';
        actionBtn.textContent = 'НАЧАТЬ ЗАЕЗД';
        actionBtn.classList.remove('cashout');

        const bet = Number(betInput.value);
        const win = Math.floor(bet * currentMultiplier);

        if (typeof addBalance === 'function') {
            if (win > 0) {
                addBalance(win, 'game:kalina:win');
            }
        }

        const winAmountText = document.getElementById('winAmountText');

        if (win > 0) {
            winAmountText.textContent = `Вы забрали: +${win} ₽ (x${currentMultiplier.toFixed(2)})`;
            winAmountText.style.color = '#a5d6a7';
        } else {
            winAmountText.textContent = `Вы забрали: 0 ₽ (x${currentMultiplier.toFixed(2)})`;
            winAmountText.style.color = '#ff3333';
        }

        winOverlay.style.display = 'block';

        setTimeout(() => {
            winOverlay.style.display = 'none';
            startOverlay.style.display = 'block';
            multiplierValue.textContent = 'x0.00';
            multiplierValue.style.color = '#d4ff00';
            updatePlayButtonState();
            draw();
        }, 2000);
    }

    actionBtn.addEventListener('click', () => {
        if (actionBtn.disabled) return;
        if (!isPlaying) {
            startGame();
        } else {
            cashout();
        }
    });

    // Первичная инициализация
    updateBetUI();

    // Когда баланс загрузится с сервера — обновляем состояние кнопки
    if (window.balanceReady) {
        window.balanceReady.then(() => {
            updatePlayButtonState();
        });
    }

    draw();
});