const Game = {
    scene: null,
    camera: null,
    renderer: null,
    gunMesh: null,
    zoneRingMesh: null,
    player: null,
    playerVelocity: new THREE.Vector3(),
    canJump: true,

    rules: null,
    playerHP: 200,
    maxHP: 200,
    glooWallsLeft: 3,
    medkitsLeft: 3,
    isHealing: false,
    isReloading: false,
    isScoped: false,
    kills: 0,
    isGameRunning: false,
    recoilOffset: 0,

    weapons: [
        { name: 'AK-47', damage: 28, fireRate: 140, maxAmmo: 30, ammo: 30, pellets: 1, spread: 0.015, color: 0x1e293b },
        { name: 'M1887', damage: 18, fireRate: 650, maxAmmo: 2, ammo: 2, pellets: 6, spread: 0.09, color: 0x78350f },
        { name: 'AWM', damage: 110, fireRate: 950, maxAmmo: 5, ammo: 5, pellets: 1, spread: 0.002, color: 0x14532d }
    ],
    currentWeaponIdx: 0,

    zoneRadius: 100,
    minZoneRadius: 18,

    remotePlayers: {},
    bullets: [],
    glooWalls: [],
    lootBoxes: [],

    yaw: 0,
    pitch: 0,
    moveForward: 0,
    moveRight: 0,
    isFiring: false,
    lastShotTime: 0,
    audioCtx: new (window.AudioContext || window.webkitAudioContext)(),

    playTone(freqStart, freqEnd, duration, type = 'sawtooth') {
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freqStart, this.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(freqEnd, this.audioCtx.currentTime + duration);
        gain.gain.setValueAtTime(0.2, this.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.start();
        osc.stop(this.audioCtx.currentTime + duration);
    },

    init(playersList, rules) {
        this.rules = rules;
        this.maxHP = rules.startHP;
        this.playerHP = rules.startHP;
        this.glooWallsLeft = rules.gloo === 'unlimited' ? 999 : parseInt(rules.gloo, 10);
        this.medkitsLeft = 3;
        this.zoneRadius = 100;

        document.getElementById('maxHpText').innerText = this.maxHP;
        document.getElementById('hudModeBadge').innerText =
            rules.mode === 'squad' ? '2V2 CLASH SQUAD' : 'FREE-FOR-ALL';

        document.getElementById('lobbyScreen').style.display = 'none';
        document.getElementById('hud').style.display = 'block';

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x7dd3fc);
        this.scene.fog = new THREE.Fog(0x7dd3fc, 30, 175);

        this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        this.renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gameCanvas'), antialias: true });
        this.renderer.setSize(window.innerWidth, window.innerHeight);

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.65));
        const dirLight = new THREE.DirectionalLight(0xfffbeb, 0.9);
        dirLight.position.set(60, 110, 50);
        this.scene.add(dirLight);

        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(200, 200),
            new THREE.MeshLambertMaterial({ color: 0x3f8252 })
        );
        ground.rotation.x = -Math.PI / 2;
        this.scene.add(ground);

        this.createWall(0, 5, -100, 200, 10, 2, 0x475569);
        this.createWall(0, 5, 100, 200, 10, 2, 0x475569);
        this.createWall(-100, 5, 0, 2, 10, 200, 0x475569);
        this.createWall(100, 5, 0, 2, 10, 200, 0x475569);

        if (rules.zone === 'on') {
            const zoneGeo = new THREE.CylinderGeometry(this.zoneRadius, this.zoneRadius, 18, 48, 1, true);
            const zoneMat = new THREE.MeshBasicMaterial({
                color: 0x0ea5e9,
                transparent: true,
                opacity: 0.25,
                side: THREE.DoubleSide
            });
            this.zoneRingMesh = new THREE.Mesh(zoneGeo, zoneMat);
            this.zoneRingMesh.position.y = 9;
            this.scene.add(this.zoneRingMesh);
        }

        const structures = [
            { x: -22, z: 12, w: 9, h: 6, d: 9, c: 0xb45309 },
            { x: 26, z: 16, w: 10, h: 5, d: 6, c: 0x991b1b },
            { x: 0, z: -16, w: 13, h: 7, d: 10, c: 0x334155 },
            { x: -36, z: -26, w: 7, h: 4, d: 7, c: 0x065f46 },
            { x: 36, z: -22, w: 8, h: 6, d: 8, c: 0x7c2d12 }
        ];
        structures.forEach(p => this.createWall(p.x, p.h / 2, p.z, p.w, p.h, p.d, p.c));

        [[-45, 35], [45, 35], [-45, -55], [45, -55], [0, 35], [22, -35], [-25, -5]]
            .forEach(([tx, tz]) => this.createTree3D(tx, tz));

        [[-8, 22], [14, 6], [-18, -12], [18, -8]]
            .forEach(([bx, bz]) => this.createBarrel3D(bx, bz));

        this.createLootBox3D("map-loot-1", 0, 0, this.generateRandomLoot());
        this.createLootBox3D("map-loot-2", -14, -10, this.generateRandomLoot());
        this.createLootBox3D("map-loot-3", 14, 10, this.generateRandomLoot());

        playersList.forEach(p => {
            if (p.id === Network.myId) {
                Network.myTeam = p.team;
                this.player = new THREE.Object3D();
                this.player.position.set(p.spawnX, 2, p.spawnZ);
                this.scene.add(this.player);
                this.camera.position.set(0, 1.5, 0);
                this.player.add(this.camera);

                this.gunMesh = new THREE.Mesh(
                    new THREE.BoxGeometry(0.15, 0.2, 0.9),
                    new THREE.MeshLambertMaterial({ color: this.weapons[0].color })
                );
                this.gunMesh.position.set(0.32, -0.3, -0.55);
                this.camera.add(this.gunMesh);
            } else {
                this.createCharacterMesh(p, rules.startHP);
            }
        });

        this.setupControls();
        this.isGameRunning = true;
        this.switchWeapon(0);
        this.updateHUD();
        this.animate();
    },

    createWall(x, y, z, w, h, d, color) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshLambertMaterial({ color })
        );
        mesh.position.set(x, y, z);
        this.scene.add(mesh);
    },

    createTree3D(x, z) {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(0.5, 0.7, 4, 8),
            new THREE.MeshLambertMaterial({ color: 0x5c3a21 })
        );
        trunk.position.y = 2;
        tree.add(trunk);

        const foliage = new THREE.Mesh(
            new THREE.ConeGeometry(3.2, 6.5, 8),
            new THREE.MeshLambertMaterial({ color: 0x15803d })
        );
        foliage.position.y = 6.5;
        tree.add(foliage);

        tree.position.set(x, 0, z);
        this.scene.add(tree);
    },

    createBarrel3D(x, z) {
        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.7, 0.7, 1.8, 12),
            new THREE.MeshLambertMaterial({ color: 0xdc2626 })
        );
        barrel.position.set(x, 0.9, z);
        this.scene.add(barrel);
    },

    createCharacterMesh(p, startHP) {
        const group = new THREE.Group();
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(1.2, 2.2, 0.8),
            new THREE.MeshLambertMaterial({ color: p.color })
        );
        body.position.y = 1.1;
        group.add(body);

        const head = new THREE.Mesh(
            new THREE.BoxGeometry(0.8, 0.8, 0.8),
            new THREE.MeshLambertMaterial({ color: 0xfde047 })
        );
        head.position.y = 2.6;
        group.add(head);

        const badge = new THREE.Mesh(
            new THREE.BoxGeometry(1.1, 0.2, 0.15),
            new THREE.MeshBasicMaterial({
                color: this.rules.mode === 'squad' && p.team === Network.myTeam ? 0x22c55e : 0xef4444
            })
        );
        badge.position.y = 3.35;
        group.add(badge);

        group.position.set(p.spawnX, 0, p.spawnZ);
        this.scene.add(group);

        this.remotePlayers[p.id] = {
            id: p.id,
            name: p.name,
            team: p.team,
            mesh: group,
            hp: startHP,
            alive: true,
            isBot: p.isBot,
            lastShot: 0,
            moveDir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(),
            changeDirTime: 0
        };
    },

    switchWeapon(idx) {
        if (this.isReloading) return;
        this.currentWeaponIdx = idx;
        const wpn = this.weapons[idx];
        if (this.gunMesh) {
            this.gunMesh.material.color.setHex(wpn.color);
            this.gunMesh.scale.z = idx === 2 ? 1.45 : (idx === 1 ? 0.85 : 1.0);
        }
        if (idx !== 2 && this.isScoped) this.toggleScope(false);

        document.querySelectorAll('.weapon-slot').forEach((el, i) => {
            el.classList.toggle('active', i === idx);
        });
        this.updateHUD();
    },

    toggleScope(forceState = null) {
        this.isScoped = forceState !== null ? forceState : !this.isScoped;
        this.camera.fov = this.isScoped ? 32 : 75;
        this.camera.updateProjectionMatrix();
        document.getElementById('sniperScopeOverlay').style.display =
            (this.isScoped && this.currentWeaponIdx === 2) ? 'block' : 'none';
    },

    generateRandomLoot() {
        return {
            medkits: 2 + Math.floor(Math.random() * 2),
            gloo: 3 + Math.floor(Math.random() * 3),
            hpBoost: 45 + Math.floor(Math.random() * 30)
        };
    },

    createLootBox3D(boxId, x, z, lootData = null) {
        if (this.lootBoxes.some(b => b.id === boxId)) return;
        const group = new THREE.Group();

        const base = new THREE.Mesh(
            new THREE.BoxGeometry(1.5, 1.05, 1.5),
            new THREE.MeshLambertMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.4 })
        );
        base.position.y = 0.52;
        group.add(base);

        const stripe = new THREE.Mesh(
            new THREE.BoxGeometry(1.54, 0.22, 1.54),
            new THREE.MeshLambertMaterial({ color: 0xb91c1c })
        );
        stripe.position.y = 0.95;
        group.add(stripe);

        const beacon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.14, 5.5, 8),
            new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.45 })
        );
        beacon.position.y = 3.2;
        group.add(beacon);

        group.position.set(x, 0, z);
        this.scene.add(group);

        this.lootBoxes.push({ id: boxId, mesh: group, x, z, loot: lootData || this.generateRandomLoot() });
    },

    removeLootBox3D(boxId) {
        const idx = this.lootBoxes.findIndex(b => b.id === boxId);
        if (idx !== -1) {
            this.scene.remove(this.lootBoxes[idx].mesh);
            this.lootBoxes.splice(idx, 1);
        }
        document.getElementById('lootPromptBtn').style.display = 'none';
    },

    findNearestLootBox() {
        if (!this.player || this.playerHP <= 0) return null;
        let nearest = null, minD = 4.5;
        this.lootBoxes.forEach(box => {
            const d = Math.hypot(this.player.position.x - box.x, this.player.position.z - box.z);
            if (d < minD) { minD = d; nearest = box; }
        });
        return nearest;
    },

    collectNearbyLootBox() {
        const box = this.findNearestLootBox();
        if (!box || !this.isGameRunning || this.playerHP <= 0) return;

        const l = box.loot;
        this.removeLootBox3D(box.id);
        Network.send({ type: 'claimLoot', boxId: box.id });

        this.medkitsLeft += l.medkits;
        if (this.rules.gloo !== 'unlimited') this.glooWallsLeft += l.gloo;
        this.weapons.forEach(w => w.ammo = w.maxAmmo);
        this.playerHP = Math.min(this.maxHP, this.playerHP + l.hpBoost);

        this.playTone(580, 960, 0.22, 'triangle');
        this.updateHUD();

        const toast = document.getElementById('lootToast');
        toast.innerText = `📦 Loot: +${l.medkits} Med, +${l.gloo} Wall, +${l.hpBoost} HP, All Ammo Full!`;
        toast.style.display = 'block';
        setTimeout(() => { toast.style.display = 'none'; }, 2400);
    },

    deployGlooWall() {
        if (!this.isGameRunning || this.playerHP <= 0) return;
        if (this.rules.gloo !== 'unlimited' && this.glooWallsLeft <= 0) return;

        if (this.rules.gloo !== 'unlimited') this.glooWallsLeft--;
        this.updateHUD();

        const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
        const wx = this.player.position.x + forward.x * 3.5;
        const wz = this.player.position.z + forward.z * 3.5;
        const wallId = Network.myId + "-gw-" + Date.now();

        this.createGlooWall3D(wallId, wx, wz, this.yaw);
        this.playTone(320, 120, 0.18, 'triangle');
        Network.send({ type: 'glooWall', wallId, x: wx, z: wz, yaw: this.yaw });
    },

    createGlooWall3D(wallId, x, z, rotationY) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(4.2, 3.2, 0.5),
            new THREE.MeshLambertMaterial({
                color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.35,
                transparent: true, opacity: 0.88
            })
        );
        mesh.position.set(x, 1.6, z);
        mesh.rotation.y = rotationY;
        this.scene.add(mesh);

        const box = new THREE.Box3().setFromObject(mesh);
        this.glooWalls.push({ id: wallId, mesh, hp: 160, box });

        setTimeout(() => {
            const idx = this.glooWalls.findIndex(w => w.id === wallId);
            if (idx !== -1) {
                this.scene.remove(this.glooWalls[idx].mesh);
                this.glooWalls.splice(idx, 1);
            }
        }, 16000);
    },

    useMedkit() {
        if (!this.isGameRunning || this.playerHP <= 0 || this.isHealing || this.medkitsLeft <= 0 || this.playerHP >= this.maxHP) return;
        this.isHealing = true;
        this.medkitsLeft--;
        this.updateHUD();
        document.getElementById('healProgressBox').style.display = 'block';
        this.playTone(440, 660, 0.25, 'sine');

        setTimeout(() => {
            this.isHealing = false;
            document.getElementById('healProgressBox').style.display = 'none';
            if (this.playerHP > 0) {
                this.playerHP = Math.min(this.maxHP, this.playerHP + 75);
                this.playTone(520, 880, 0.2, 'sine');
                this.updateHUD();
            }
        }, 2200);
    },

    playerShoot() {
        const wpn = this.weapons[this.currentWeaponIdx];
        const now = Date.now();
        if (this.isReloading || now - this.lastShotTime < wpn.fireRate || this.playerHP <= 0) return;
        if (wpn.ammo <= 0) { this.reloadWeapon(); return; }

        wpn.ammo--;
        this.lastShotTime = now;
        this.updateHUD();

        const baseDir = new THREE.Vector3();
        this.camera.getWorldDirection(baseDir);
        const startPos = new THREE.Vector3();
        this.camera.getWorldPosition(startPos);
        startPos.addScaledVector(baseDir, 1);

        for (let p = 0; p < wpn.pellets; p++) {
            const dir = baseDir.clone();
            dir.x += (Math.random() - 0.5) * wpn.spread;
            dir.y += (Math.random() - 0.5) * wpn.spread;
            dir.z += (Math.random() - 0.5) * wpn.spread;
            dir.normalize();

            this.spawnBullet3D(startPos, dir, Network.myId, Network.myName, Network.myTeam, wpn.damage);
            Network.send({
                type: 'shoot', id: Network.myId, name: Network.myName, team: Network.myTeam,
                ox: startPos.x, oy: startPos.y, oz: startPos.z,
                dx: dir.x, dy: dir.y, dz: dir.z, dmg: wpn.damage
            });
        }
    },

    spawnBullet3D(origin, dir, shooterId, shooterName, shooterTeam, dmg = 25) {
        const bullet = new THREE.Mesh(
            new THREE.SphereGeometry(0.16, 8, 8),
            new THREE.MeshBasicMaterial({ color: shooterId === Network.myId ? 0xffff00 : 0xff0000 })
        );
        bullet.position.copy(origin);
        this.scene.add(bullet);

        this.bullets.push({ mesh: bullet, dir: dir.clone().normalize(), shooterId, shooterName, shooterTeam, dmg, life: 95 });
        if (shooterId === Network.myId) {
            this.playTone(180, 30, 0.1, 'sawtooth');
            this.recoilOffset = 0.09;
        }
    },

    reloadWeapon() {
        const wpn = this.weapons[this.currentWeaponIdx];
        if (this.isReloading || wpn.ammo === wpn.maxAmmo) return;
        this.isReloading = true;
        document.getElementById('ammoText').innerText = "...";
        setTimeout(() => {
            wpn.ammo = wpn.maxAmmo;
            this.isReloading = false;
            this.updateHUD();
        }, 1100);
    },

    showDamagePopup(dmg) {
        const el = document.getElementById('damagePopup');
        el.innerText = `-${dmg}`;
        el.style.display = 'block';
        setTimeout(() => { el.style.display = 'none'; }, 350);
    },

    triggerHitMarker() {
        const ch = document.getElementById('crosshair');
        ch.classList.add('hit');
        ch.style.transform = 'translate(-50%, -50%) scale(1.25)';
        setTimeout(() => {
            ch.classList.remove('hit');
            ch.style.transform = 'translate(-50%, -50%) scale(1)';
        }, 120);
    },

    applyPlayerDamage(dmg, killerName) {
        this.playerHP -= dmg;
        const df = document.getElementById('damageFlash');
        df.style.display = 'block';
        setTimeout(() => { df.style.display = 'none'; }, 180);

        this.updateHUD();
        if (this.playerHP <= 0) {
            Network.send({ type: 'eliminated', victimId: Network.myId, victimName: Network.myName, killerName });
            this.addKillFeed(`${killerName} eliminated ${Network.myName}`);
            this.checkMatchEnd();
        }
    },

    handleEntityEliminated(victimId, victimName, killerName, broadcastDrop) {
        let dropPos = null;
        if (this.remotePlayers[victimId] && this.remotePlayers[victimId].alive) {
            this.remotePlayers[victimId].alive = false;
            dropPos = this.remotePlayers[victimId].mesh.position.clone();
            this.scene.remove(this.remotePlayers[victimId].mesh);
        } else if (victimId === Network.myId && this.player) {
            dropPos = this.player.position.clone();
        }

        this.addKillFeed(`${killerName} eliminated ${victimName}`);
        if (killerName === Network.myName) this.kills++;
        this.updateHUD();
        this.checkMatchEnd();

        if (broadcastDrop && dropPos) {
            const boxId = "loot-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
            const lootData = this.generateRandomLoot();
            this.createLootBox3D(boxId, dropPos.x, dropPos.z, lootData);
            Network.send({ type: 'spawnLoot', boxId, x: dropPos.x, z: dropPos.z, loot: lootData });
        }
    },

    onNetworkEvent(data) {
        if (data.type === 'move') {
            const target = this.remotePlayers[data.id];
            if (target && target.alive) {
                target.mesh.position.set(data.x, data.y - 2, data.z);
                target.mesh.rotation.y = data.yaw;
            }
        } else if (data.type === 'shoot') {
            this.spawnBullet3D(
                new THREE.Vector3(data.ox, data.oy, data.oz),
                new THREE.Vector3(data.dx, data.dy, data.dz),
                data.id, data.name, data.team, data.dmg || 25
            );
        } else if (data.type === 'glooWall') {
            this.createGlooWall3D(data.wallId, data.x, data.z, data.yaw);
        } else if (data.type === 'spawnLoot') {
            this.createLootBox3D(data.boxId, data.x, data.z, data.loot);
        } else if (data.type === 'claimLoot') {
            this.removeLootBox3D(data.boxId);
        } else if (data.type === 'hit') {
            if (data.targetId === Network.myId && this.playerHP > 0) {
                this.applyPlayerDamage(data.damage, data.killerName);
            }
        } else if (data.type === 'eliminated') {
            this.handleEntityEliminated(data.victimId, data.victimName, data.killerName, false);
        }
    },

    addKillFeed(text) {
        const feed = document.getElementById('killFeed');
        const item = document.createElement('div');
        item.innerText = text;
        feed.prepend(item);
        setTimeout(() => item.remove(), 4000);
    },

    updateHUD() {
        const wpn = this.weapons[this.currentWeaponIdx];
        document.getElementById('hpText').innerText = Math.max(0, Math.ceil(this.playerHP));
        document.getElementById('hpBar').style.width = Math.max(0, (this.playerHP / this.maxHP) * 100) + '%';
        document.getElementById('weaponNameHud').innerText = wpn.name;
        if (!this.isReloading) document.getElementById('ammoText').innerText = wpn.ammo;
        document.getElementById('maxAmmoText').innerText = wpn.maxAmmo;
        document.getElementById('killCount').innerText = this.kills;
        document.getElementById('glooCountText').innerText = this.rules.gloo === 'unlimited' ? '∞' : this.glooWallsLeft;
        document.getElementById('medCountText').innerText = this.medkitsLeft;

        let alive = this.playerHP > 0 ? 1 : 0;
        Object.values(this.remotePlayers).forEach(p => { if (p.alive) alive++; });
        document.getElementById('aliveCount').innerText = alive;
    },

    drawMinimap() {
        const canvas = document.getElementById('minimapCanvas');
        const ctx = canvas.getContext('2d');
        const size = 120;
        const scale = size / 200;

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, size, size);

        if (this.rules.zone === 'on') {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(size / 2, size / 2, this.zoneRadius * scale, 0, Math.PI * 2);
            ctx.stroke();
        }

        ctx.fillStyle = '#facc15';
        this.lootBoxes.forEach(b => {
            ctx.fillRect((b.x + 100) * scale - 2, (b.z + 100) * scale - 2, 4, 4);
        });

        Object.values(this.remotePlayers).forEach(p => {
            if (!p.alive) return;
            const isAlly = this.rules.mode === 'squad' && p.team === Network.myTeam;
            ctx.fillStyle = isAlly ? '#22c55e' : '#ef4444';
            ctx.beginPath();
            ctx.arc((p.mesh.position.x + 100) * scale, (p.mesh.position.z + 100) * scale, 3.5, 0, Math.PI * 2);
            ctx.fill();
        });

        if (this.player && this.playerHP > 0) {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc((this.player.position.x + 100) * scale, (this.player.position.z + 100) * scale, 4, 0, Math.PI * 2);
            ctx.fill();
        }
    },

    checkMatchEnd() {
        if (!this.isGameRunning) return;
        const aliveRemotes = Object.values(this.remotePlayers).filter(p => p.alive);

        if (this.rules.mode === 'squad') {
            const aliveTeams = new Set();
            if (this.playerHP > 0) aliveTeams.add(Network.myTeam);
            aliveRemotes.forEach(p => aliveTeams.add(p.team));
            if (aliveTeams.size <= 1) {
                this.endGame(this.playerHP > 0 && aliveTeams.has(Network.myTeam));
            }
        } else {
            if (this.playerHP <= 0) this.endGame(false);
            else if (aliveRemotes.length === 0) this.endGame(true);
        }
    },

    endGame(isWin) {
        this.isGameRunning = false;
        if (document.pointerLockElement) document.exitPointerLock();
        document.getElementById('hud').style.display = 'none';
        document.getElementById('endScreen').style.display = 'flex';
        document.getElementById('endTitle').innerText = isWin ? "BOOYAH! (জয়ী)" : "ELIMINATED!";
        document.getElementById('endTitle').style.color = isWin ? "#f59e0b" : "#ef4444";
        document.getElementById('endStats').innerText = `প্লেয়ার: ${Network.myName} | মোট কিল: ${this.kills}`;
    },

    setupControls() {
        const keys = {};
        let touchActive = false;
        window.addEventListener('keydown', e => {
            keys[e.code] = true;
            if (e.code === 'Space' && this.canJump) { this.playerVelocity.y = 0.25; this.canJump = false; }
            if (e.code === 'KeyR') this.reloadWeapon();
            if (e.code === 'KeyG') this.deployGlooWall();
            if (e.code === 'KeyH') this.useMedkit();
            if (e.code === 'KeyE') this.collectNearbyLootBox();
            if (e.code === 'Digit1') this.switchWeapon(0);
            if (e.code === 'Digit2') this.switchWeapon(1);
            if (e.code === 'Digit3') this.switchWeapon(2);
        });
        window.addEventListener('keyup', e => keys[e.code] = false);

        setInterval(() => {
            if (!this.isGameRunning || touchActive) return;
            this.moveForward = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
            this.moveRight = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
        }, 20);

        const canvas = document.getElementById('gameCanvas');
        canvas.addEventListener('click', () => {
            if (document.pointerLockElement !== canvas && window.innerWidth > 768) canvas.requestPointerLock();
        });
        document.addEventListener('mousemove', e => {
            if (document.pointerLockElement === canvas) {
                const sens = this.isScoped ? 0.001 : 0.0025;
                this.yaw -= e.movementX * sens;
                this.pitch = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, this.pitch - e.movementY * sens));
            }
        });
        document.addEventListener('mousedown', e => {
            if (document.pointerLockElement === canvas) {
                if (e.button === 0) this.isFiring = true;
                if (e.button === 2) this.toggleScope();
            }
        });
        document.addEventListener('mouseup', e => { if (e.button === 0) this.isFiring = false; });

        const joyZone = document.getElementById('joystickZone');
        const joyKnob = document.getElementById('joystickKnob');
        let joyStartX = 0, joyStartY = 0;

        joyZone.addEventListener('touchstart', e => {
            touchActive = true;
            joyStartX = e.touches[0].clientX;
            joyStartY = e.touches[0].clientY;
        });
        joyZone.addEventListener('touchmove', e => {
            if (!touchActive) return;
            let dx = e.touches[0].clientX - joyStartX;
            let dy = e.touches[0].clientY - joyStartY;
            const maxDist = 35;
            const dist = Math.hypot(dx, dy);
            if (dist > maxDist) { dx = (dx / dist) * maxDist; dy = (dy / dist) * maxDist; }
            joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
            this.moveRight = dx / maxDist;
            this.moveForward = -dy / maxDist;
        });
        joyZone.addEventListener('touchend', () => {
            touchActive = false;
            joyKnob.style.transform = `translate(0px, 0px)`;
            this.moveForward = 0;
            this.moveRight = 0;
        });

        const lookZone = document.getElementById('lookZone');
        let lastLookX = 0, lastLookY = 0;
        lookZone.addEventListener('touchstart', e => {
            lastLookX = e.changedTouches[0].clientX;
            lastLookY = e.changedTouches[0].clientY;
        });
        lookZone.addEventListener('touchmove', e => {
            const sens = this.isScoped ? 0.0025 : 0.006;
            const dx = e.changedTouches[0].clientX - lastLookX;
            const dy = e.changedTouches[0].clientY - lastLookY;
            this.yaw -= dx * sens;
            this.pitch = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, this.pitch - dy * sens));
            lastLookX = e.changedTouches[0].clientX;
            lastLookY = e.changedTouches[0].clientY;
        });

        document.getElementById('fireBtn').addEventListener('touchstart', e => { e.preventDefault(); this.isFiring = true; });
        document.getElementById('fireBtn').addEventListener('touchend', () => this.isFiring = false);
        document.getElementById('jumpBtn').addEventListener('touchstart', e => {
            e.preventDefault();
            if (this.canJump) { this.playerVelocity.y = 0.25; this.canJump = false; }
        });
        document.getElementById('reloadBtn').addEventListener('touchstart', e => { e.preventDefault(); this.reloadWeapon(); });
        document.getElementById('scopeBtn').addEventListener('click', () => this.toggleScope());

        document.getElementById('glooBtn').addEventListener('click', () => this.deployGlooWall());
        document.getElementById('medBtn').addEventListener('click', () => this.useMedkit());

        setInterval(() => {
            if (!this.isGameRunning || this.playerHP <= 0) return;
            Network.send({
                type: 'move', id: Network.myId,
                x: this.player.position.x, y: this.player.position.y, z: this.player.position.z,
                yaw: this.yaw
            });

            if (this.rules.zone === 'on') {
                const distFromCenter = Math.hypot(this.player.position.x, this.player.position.z);
                const outsideZone = distFromCenter > this.zoneRadius;
                document.getElementById('zoneVignette').style.display = outsideZone ? 'block' : 'none';
                if (outsideZone) {
                    this.applyPlayerDamage(4, "Blue Zone");
                }
            }
        }, 60);
    },

    isHostile(shooterTeam, targetTeam) {
        return this.rules.mode === 'squad' ? shooterTeam !== targetTeam : true;
    },

    animate() {
        if (!this.isGameRunning) return;
        requestAnimationFrame(() => this.animate());

        if (this.gunMesh) {
            this.gunMesh.position.z = -0.55 + this.recoilOffset;
            this.recoilOffset *= 0.75;
        }

        if (this.rules.zone === 'on' && this.zoneRadius > this.minZoneRadius) {
            this.zoneRadius -= 0.012;
            if (this.zoneRingMesh) {
                const scale = this.zoneRadius / 100;
                this.zoneRingMesh.scale.set(scale, 1, scale);
            }
            document.getElementById('zoneStatusText').innerText = `SAFE ZONE: ${Math.round(this.zoneRadius)}m`;
        }

        this.player.rotation.y = this.yaw;
        this.camera.rotation.x = this.pitch;

        const speed = 0.22;
        const forwardVec = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
        const rightVec = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);

        this.player.position.addScaledVector(forwardVec, this.moveForward * speed);
        this.player.position.addScaledVector(rightVec, this.moveRight * speed);
        this.player.position.x = Math.max(-95, Math.min(95, this.player.position.x));
        this.player.position.z = Math.max(-95, Math.min(95, this.player.position.z));

        this.player.position.y += this.playerVelocity.y;
        if (this.player.position.y > 2) this.playerVelocity.y -= 0.015;
        else { this.player.position.y = 2; this.playerVelocity.y = 0; this.canJump = true; }

        const nearBox = this.findNearestLootBox();
        document.getElementById('lootPromptBtn').style.display = nearBox ? 'block' : 'none';
        if (nearBox && Math.hypot(this.player.position.x - nearBox.x, this.player.position.z - nearBox.z) < 2.2) {
            this.collectNearbyLootBox();
        }

        this.lootBoxes.forEach(box => {
            box.mesh.children[0].rotation.y += 0.025;
            box.mesh.children[1].rotation.y += 0.025;
        });

        if (this.isFiring) this.playerShoot();

        const now = Date.now();
        if (Network.isHost) {
            Object.values(this.remotePlayers).forEach(bot => {
                if (!bot.isBot || !bot.alive) return;

                if (now > bot.changeDirTime) {
                    bot.moveDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
                    bot.changeDirTime = now + 2000 + Math.random() * 2000;
                }
                bot.mesh.position.addScaledVector(bot.moveDir, 0.1);
                bot.mesh.position.x = Math.max(-90, Math.min(90, bot.mesh.position.x));
                bot.mesh.position.z = Math.max(-90, Math.min(90, bot.mesh.position.z));

                let closestPos = null, minDist = 60;
                if (this.playerHP > 0 && this.isHostile(bot.team, Network.myTeam)) {
                    const d = bot.mesh.position.distanceTo(this.player.position);
                    if (d < minDist) { minDist = d; closestPos = this.player.position; }
                }
                Object.values(this.remotePlayers).forEach(other => {
                    if (other.id !== bot.id && other.alive && this.isHostile(bot.team, other.team)) {
                        const d = bot.mesh.position.distanceTo(other.mesh.position);
                        if (d < minDist) { minDist = d; closestPos = other.mesh.position; }
                    }
                });

                if (closestPos) {
                    bot.mesh.lookAt(closestPos.x, bot.mesh.position.y, closestPos.z);
                    if (now - bot.lastShot > 1050) {
                        bot.lastShot = now;
                        const aimDir = new THREE.Vector3().subVectors(closestPos, bot.mesh.position).normalize();
                        aimDir.x += (Math.random() - 0.5) * 0.15;
                        aimDir.z += (Math.random() - 0.5) * 0.15;
                        const startPos = bot.mesh.position.clone().add(new THREE.Vector3(0, 1.8, 0)).addScaledVector(aimDir, 1.2);
                        this.spawnBullet3D(startPos, aimDir, bot.id, bot.name, bot.team, 20);
                        Network.send({
                            type: 'shoot', id: bot.id, name: bot.name, team: bot.team,
                            ox: startPos.x, oy: startPos.y, oz: startPos.z,
                            dx: aimDir.x, dy: aimDir.y, dz: aimDir.z, dmg: 20
                        });
                    }
                }

                Network.send({
                    type: 'move', id: bot.id,
                    x: bot.mesh.position.x, y: 2, z: bot.mesh.position.z,
                    yaw: bot.mesh.rotation.y
                });
            });
        }

        for (let i = this.bullets.length - 1; i >= 0; i--) {
            const b = this.bullets[i];
            b.mesh.position.addScaledVector(b.dir, 1.9);
            b.life--;
            let hit = false;

            for (let w = this.glooWalls.length - 1; w >= 0; w--) {
                const wall = this.glooWalls[w];
                if (wall.box.containsPoint(b.mesh.position)) {
                    hit = true;
                    wall.hp -= b.dmg;
                    if (wall.hp <= 0) {
                        this.scene.remove(wall.mesh);
                        this.glooWalls.splice(w, 1);
                    }
                    break;
                }
            }

            if (!hit && (b.shooterId === Network.myId || (Network.isHost && b.shooterId.startsWith('bot-')))) {
                Object.values(this.remotePlayers).forEach(target => {
                    if (target.alive && target.id !== b.shooterId && this.isHostile(b.shooterTeam, target.team)) {
                        const center = target.mesh.position.clone().add(new THREE.Vector3(0, 1.5, 0));
                        if (b.mesh.position.distanceTo(center) < 1.5) {
                            hit = true;
                            if (b.shooterId === Network.myId) {
                                this.triggerHitMarker();
                                this.showDamagePopup(b.dmg);
                            }

                            if (target.isBot && Network.isHost) {
                                target.hp -= b.dmg;
                                if (target.hp <= 0) {
                                    this.handleEntityEliminated(target.id, target.name, b.shooterName, true);
                                    Network.send({ type: 'eliminated', victimId: target.id, victimName: target.name, killerName: b.shooterName });
                                }
                            } else if (!target.isBot) {
                                Network.send({ type: 'hit', targetId: target.id, damage: b.dmg, killerName: b.shooterName });
                            }
                        }
                    }
                });

                if (Network.isHost && b.shooterId.startsWith('bot-') && this.playerHP > 0 && this.isHostile(b.shooterTeam, Network.myTeam)) {
                    if (b.mesh.position.distanceTo(this.player.position) < 1.5) {
                        hit = true;
                        this.applyPlayerDamage(b.dmg, b.shooterName);
                    }
                }
            }

            if (hit || b.life <= 0) {
                this.scene.remove(b.mesh);
                this.bullets.splice(i, 1);
            }
        }

        this.drawMinimap();
        this.renderer.render(this.scene, this.camera);
    }
};

window.addEventListener('resize', () => {
    if (Game.camera && Game.renderer) {
        Game.camera.aspect = window.innerWidth / window.innerHeight;
        Game.camera.updateProjectionMatrix();
        Game.renderer.setSize(window.innerWidth, window.innerHeight);
    }
});
