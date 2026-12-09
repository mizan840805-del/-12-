const Network = {
    peer: null,
    isHost: false,
    myId: '',
    myName: 'Player',
    myTeam: 'A',
    connections: [],
    hostConn: null,
    lobbyPlayers: [],

    customRules: {
        mode: 'ffa',
        gloo: 'unlimited',
        startHP: 200,
        zone: 'on'
    },

    SPAWN_POINTS: [
        { x: 0, z: 65, team: 'A', color: 0xef4444 },
        { x: 0, z: -65, team: 'B', color: 0x3b82f6 },
        { x: -65, z: 0, team: 'A', color: 0xf97316 },
        { x: 65, z: 0, team: 'B', color: 0x06b6d4 }
    ],

    updateStatus(msg, color = '#38bdf8') {
        const el = document.getElementById('statusMsg');
        el.innerText = msg;
        el.style.color = color;
    },

    setRulesLock(disabled) {
        ['ruleMode', 'ruleGloo', 'ruleHP', 'ruleZone'].forEach(id => {
            document.getElementById(id).disabled = disabled;
        });
    },

    applyRulesToUI(rules) {
        document.getElementById('ruleMode').value = rules.mode;
        document.getElementById('ruleGloo').value = rules.gloo;
        document.getElementById('ruleHP').value = String(rules.startHP);
        document.getElementById('ruleZone').value = rules.zone;
    },

    syncCustomRules() {
        if (!this.isHost) return;
        this.customRules = {
            mode: document.getElementById('ruleMode').value,
            gloo: document.getElementById('ruleGloo').value,
            startHP: parseInt(document.getElementById('ruleHP').value, 10),
            zone: document.getElementById('ruleZone').value
        };
        this.broadcastLobby();
    },

    renderLobbySlots() {
        for (let i = 0; i < 4; i++) {
            const slot = document.getElementById('slot' + i);
            if (this.lobbyPlayers[i]) {
                const p = this.lobbyPlayers[i];
                const icon = p.isBot ? '🤖' : '👤';
                const teamBadge = this.customRules.mode === 'squad'
                    ? `<span class="team-tag ${p.team === 'A' ? 't-red' : 't-blue'}">Team ${p.team}</span>`
                    : '';
                slot.innerHTML = `${i + 1}. ${icon} ${p.name} ${teamBadge}`;
                slot.classList.add('filled');
            } else {
                slot.innerText = `${i + 1}. খালি স্লট`;
                slot.classList.remove('filled');
            }
        }

        const startBtn = document.getElementById('startBtn');
        if (this.isHost) {
            startBtn.disabled = this.lobbyPlayers.length < 2;
            startBtn.innerText = this.lobbyPlayers.length < 2
                ? "কমপক্ষে ২ জন প্রয়োজন"
                : `START MATCH (${this.lobbyPlayers.length} PLAYERS)`;
        } else {
            startBtn.disabled = true;
            startBtn.innerText = "হোস্ট ম্যাচ শুরু করার অপেক্ষায়...";
        }
    },

    createRoom() {
        this.myName = document.getElementById('playerNameInput').value.trim() || "Host";
        const roomCode = Math.floor(1000 + Math.random() * 9000).toString();
        const fullPeerId = "minhaj-pro-br-" + roomCode;

        this.updateStatus("প্রিমিয়াম কাস্টম রুম তৈরি হচ্ছে...");
        this.peer = new Peer(fullPeerId);

        this.peer.on('open', (id) => {
            this.isHost = true;
            this.myId = id;
            this.myTeam = this.SPAWN_POINTS[0].team;
            document.getElementById('connectionControls').style.display = 'none';
            document.getElementById('roomBanner').style.display = 'block';
            document.getElementById('displayRoomCode').innerText = roomCode;
            this.setRulesLock(false);
            this.updateStatus("রুম তৈরি হয়েছে! বন্ধুদের কোড দিন।", "#10b981");

            this.lobbyPlayers = [{
                id: this.myId,
                name: this.myName + " (Host)",
                isBot: false,
                team: this.SPAWN_POINTS[0].team,
                color: this.SPAWN_POINTS[0].color,
                spawnX: this.SPAWN_POINTS[0].x,
                spawnZ: this.SPAWN_POINTS[0].z
            }];
            this.renderLobbySlots();
        });

        this.peer.on('connection', (conn) => {
            if (this.lobbyPlayers.length >= 4) {
                conn.close();
                return;
            }
            this.connections.push(conn);
            conn.on('data', (data) => this.handleData(data, conn));
            conn.on('close', () => {
                this.lobbyPlayers = this.lobbyPlayers.filter(p => p.id !== conn.peer);
                this.connections = this.connections.filter(c => c !== conn);
                this.broadcastLobby();
            });
        });

        this.peer.on('error', () => {
            this.updateStatus("নেটওয়ার্ক সমস্যা! আবার চেষ্টা করুন।", "#ef4444");
        });
    },

    joinRoom() {
        this.myName = document.getElementById('playerNameInput').value.trim() || "Player";
        const code = document.getElementById('roomCodeInput').value.trim();
        if (!code) {
            this.updateStatus("৪ সংখ্যার রুম কোড দিন!", "#f59e0b");
            return;
        }

        this.updateStatus("কাস্টম রুমে যুক্ত হচ্ছে...");
        this.peer = new Peer();

        this.peer.on('open', (id) => {
            this.myId = id;
            this.hostConn = this.peer.connect("minhaj-pro-br-" + code);

            this.hostConn.on('open', () => {
                this.isHost = false;
                document.getElementById('connectionControls').style.display = 'none';
                document.getElementById('addBotBtn').style.display = 'none';
                this.setRulesLock(true);
                this.updateStatus("সফলভাবে রুমে যুক্ত হয়েছেন!", "#10b981");
                this.hostConn.send({ type: 'join', id: this.myId, name: this.myName });
            });

            this.hostConn.on('data', (data) => this.handleData(data));
            this.hostConn.on('close', () => {
                alert("হোস্ট রুম বন্ধ করে দিয়েছে!");
                location.reload();
            });
        });

        this.peer.on('error', () => {
            this.updateStatus("রুম খুঁজে পাওয়া যায়নি!", "#ef4444");
        });
    },

    addBotToLobby() {
        if (!this.isHost || this.lobbyPlayers.length >= 4) return;
        const idx = this.lobbyPlayers.length;
        const botNames = ["Bot Alpha", "Bot Bravo", "Bot Charlie"];
        this.lobbyPlayers.push({
            id: "bot-" + idx + "-" + Math.floor(Math.random() * 100),
            name: botNames[idx - 1] || "Bot " + idx,
            isBot: true,
            team: this.SPAWN_POINTS[idx].team,
            color: this.SPAWN_POINTS[idx].color,
            spawnX: this.SPAWN_POINTS[idx].x,
            spawnZ: this.SPAWN_POINTS[idx].z
        });
        this.broadcastLobby();
    },

    broadcastLobby() {
        this.renderLobbySlots();
        this.connections.forEach(c => c.send({
            type: 'lobbyUpdate',
            players: this.lobbyPlayers,
            rules: this.customRules
        }));
    },

    hostStartGame() {
        if (!this.isHost || this.lobbyPlayers.length < 2) return;
        this.syncCustomRules();
        this.connections.forEach(c => c.send({
            type: 'startGame',
            players: this.lobbyPlayers,
            rules: this.customRules
        }));
        Game.init(this.lobbyPlayers, this.customRules);
    },

    send(payload) {
        if (this.isHost) {
            this.connections.forEach(c => c.send(payload));
        } else if (this.hostConn && this.hostConn.open) {
            this.hostConn.send(payload);
        }
    },

    handleData(data, senderConn = null) {
        if (data.type === 'join' && this.isHost) {
            if (this.lobbyPlayers.length < 4) {
                const idx = this.lobbyPlayers.length;
                this.lobbyPlayers.push({
                    id: data.id,
                    name: data.name,
                    isBot: false,
                    team: this.SPAWN_POINTS[idx].team,
                    color: this.SPAWN_POINTS[idx].color,
                    spawnX: this.SPAWN_POINTS[idx].x,
                    spawnZ: this.SPAWN_POINTS[idx].z
                });
                this.broadcastLobby();
            }
        } else if (data.type === 'lobbyUpdate') {
            this.lobbyPlayers = data.players;
            if (data.rules) {
                this.customRules = data.rules;
                this.applyRulesToUI(this.customRules);
            }
            this.renderLobbySlots();
        } else if (data.type === 'startGame') {
            this.lobbyPlayers = data.players;
            if (data.rules) this.customRules = data.rules;
            Game.init(this.lobbyPlayers, this.customRules);
        } else {
            if (this.isHost) {
                this.connections.forEach(c => {
                    if (c !== senderConn && c.peer !== data.id) c.send(data);
                });
            }
            Game.onNetworkEvent(data);
        }
    }
};
