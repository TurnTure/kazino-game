// ===== js/profile.js =====

async function loadProfileStats() {
    try {
        const res = await fetch('/api/profile/stats');
        if (!res.ok) {
            console.error('Не авторизован');
            return;
        }
        const data = await res.json();

        const formatMoney = (num) => {
            return Math.round(num).toLocaleString('ru-RU') + ' ШР';
        };

        // 1. Имя пользователя
        const nameEl = document.getElementById('profileName');
        if (nameEl) nameEl.textContent = data.userName;

        // 2. Заполняем верхние карточки (общие)
        const wonEl = document.getElementById('statWon');
        if (wonEl) wonEl.textContent = formatMoney(data.totalWon);

        const betEl = document.getElementById('statBet');
        if (betEl) betEl.textContent = formatMoney(data.totalBet);

        const netEl = document.getElementById('statNet');
        if (netEl) {
            netEl.textContent = (data.netResult > 0 ? '+' : '') + formatMoney(data.netResult);
        }

        const sessionsEl = document.getElementById('statSessions');
        if (sessionsEl) sessionsEl.textContent = data.sessionsCount;

        // 3. Заполняем таблицу по играм
        const tableBody = document.querySelector('.stats-table tbody');
        if (tableBody) {
            tableBody.innerHTML = '';

            if (!data.games || data.games.length === 0) {
                tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 20px;">Вы ещё не играли в игры</td></tr>';
            } else {
                // Строка "Все игры" сверху
                const totalRow = document.createElement('tr');
                totalRow.innerHTML = `
                    <td><img src="./img/Знак.png" width="24" style="vertical-align: middle; margin-right: 8px;"> Все игры</td>
                    <td>${Math.round(data.totalBet)}</td>
                    <td>${Math.round(data.totalWon)}</td>
                    <td class="${data.netResult >= 0 ? 'text-green' : 'text-red'}">${Math.round(data.netResult)}</td>
                    <td>${data.sessionsCount}</td>
                `;
                tableBody.appendChild(totalRow);

                data.games.forEach(game => {
                    const row = document.createElement('tr');
                    row.innerHTML = `
                        <td><img src="./img/Знак.png" width="24" style="vertical-align: middle; margin-right: 8px;"> ${game.name}</td>
                        <td>${Math.round(game.bet)}</td>
                        <td>${Math.round(game.won)}</td>
                        <td class="${game.net >= 0 ? 'text-green' : 'text-red'}">${Math.round(game.net)}</td>
                        <td>${game.sessions}</td>
                    `;
                    tableBody.appendChild(row);
                });
            }
        }

        // 4. Счётчик сессий
        const sessionsCountEl = document.getElementById('sessionsCount');
        if (sessionsCountEl) sessionsCountEl.textContent = data.sessionsCount;

        // 5. Список последних игр (recentSessions)
        const sessionList = document.getElementById('sessionList');
        if (sessionList && data.recentSessions) {
            if (data.recentSessions.length === 0) {
                sessionList.innerHTML = '<p style="font-family: sans-serif; color: #8A7461; font-size: 13px;">Вы ещё не играли</p>';
            } else {
                sessionList.innerHTML = data.recentSessions.map(s => {
                    const sign = s.delta >= 0 ? '+' : '';
                    const cls = s.delta >= 0 ? 'text-green' : 'text-red';
                    return `
                        <div class="session-item">
                            <div class="session-name">${s.game}</div>
                            <div class="session-time ${cls}">${sign}${Math.round(s.delta)} ШР</div>
                        </div>
                    `;
                }).join('');
            }
        }

    } catch (e) {
        console.error('Не удалось загрузить статистику:', e);
    }
}

// Ждем загрузки страницы и проверяем, что мы на странице профиля
document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('.profile-layout')) {
        loadProfileStats();
    }
});