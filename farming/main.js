/**
 * Codebase Complexity Terrain - Three.js Visualization
 * With debug overlay for loaded files and complexity
 */

// Global variables
let scene, camera, renderer, controls;
let terrainGroup;
let raycaster, mouse;
let files = [];
let hoveredCell = null;
let selectedCell = null;
let animationId;

// Debug overlay
const debugOverlay = document.createElement('div');
debugOverlay.style.position = 'fixed';
debugOverlay.style.bottom = '10px';
debugOverlay.style.left = '10px';
debugOverlay.style.maxHeight = '150px';
debugOverlay.style.overflowY = 'auto';
debugOverlay.style.backgroundColor = 'rgba(0,0,0,0.7)';
debugOverlay.style.color = '#fff';
debugOverlay.style.fontSize = '12px';
debugOverlay.style.padding = '5px';
debugOverlay.style.borderRadius = '4px';
debugOverlay.style.zIndex = '9999';
debugOverlay.innerHTML = '<strong>Debug Overlay</strong><br>';
document.body.appendChild(debugOverlay);

// View modes
let viewMode = { hotspots: false, flatten: false };

// Constants
const CELL_SIZE = 1, CELL_GAP = 0.15, MIN_HEIGHT = 0.5, MAX_HEIGHT = 12, GRID_SIZE = 10;

// Color scheme
const COLORS = {
    low: new THREE.Color(0x3fb950),
    medium: new THREE.Color(0xd29922),
    high: new THREE.Color(0xf85149),
    hover: new THREE.Color(0x58a6ff),
    selected: new THREE.Color(0xa371f7),
    grid: new THREE.Color(0x21262d)
};

// Complexity thresholds
const COMPLEXITY_THRESHOLDS = { low: 30, high: 60 };

// Initialize
async function init() {
    await loadData();
    setupScene();
    createTerrain();
    setupEventListeners();
    updateUI();
    animate();
}

// Load JSON data
async function loadData() {
    try {
        const response = await fetch('complexity-data.json');
        const data = await response.json();
        files = data.files || [];
        document.getElementById('loading-overlay').classList.add('hidden');
        debugLog(`Loaded ${files.length} files`);
        console.log('Loaded files:', files);
    } catch (error) {
        console.error('Error loading data:', error);
        document.querySelector('#loading-overlay p').textContent = 'Error loading data';
        debugLog('Error loading data: ' + error);
    }
}

// Setup scene
function setupScene() {
    const container = document.getElementById('canvas-container');
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1117);
    scene.fog = new THREE.Fog(0x0d1117, 50, 150);

    camera = new THREE.PerspectiveCamera(60, window.innerWidth/window.innerHeight, 0.1, 1000);
    camera.position.set(30, 40, 30);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 10;
    controls.maxDistance = 100;
    controls.maxPolarAngle = Math.PI / 2.1;
    controls.target.set(0, 0, 0);

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    terrainGroup = new THREE.Group();
    scene.add(terrainGroup);

    setupLighting();
    addGridHelper();
}

function setupLighting() {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4); scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(50, 80, 50); directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048; directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.near = 0.5; directionalLight.shadow.camera.far = 200;
    directionalLight.shadow.camera.left = -50; directionalLight.shadow.camera.right = 50;
    directionalLight.shadow.camera.top = 50; directionalLight.shadow.camera.bottom = -50;
    scene.add(directionalLight);

    const fillLight = new THREE.DirectionalLight(0x58a6ff, 0.3); fillLight.position.set(-30, 20, -30); scene.add(fillLight);
    const hemisphereLight = new THREE.HemisphereLight(0xffffff, 0x0d1117, 0.3); scene.add(hemisphereLight);
}

function addGridHelper() {
    const gridHelper = new THREE.GridHelper(100, 100, COLORS.grid, COLORS.grid);
    gridHelper.position.y = -0.01;
    gridHelper.material.opacity = 0.3;
    gridHelper.material.transparent = true;
    scene.add(gridHelper);
}

// Color mapping
function getColorForComplexity(score) {
    if (score < COMPLEXITY_THRESHOLDS.low) {
        const t = score / COMPLEXITY_THRESHOLDS.low;
        return COLORS.low.clone().lerp(COLORS.medium, t);
    } else if (score < COMPLEXITY_THRESHOLDS.high) {
        const t = (score - COMPLEXITY_THRESHOLDS.low) / (COMPLEXITY_THRESHOLDS.high - COMPLEXITY_THRESHOLDS.low);
        return COLORS.medium.clone().lerp(COLORS.high, t);
    } else {
        return COLORS.high;
    }
}

// ======================
// CREATE TERRAIN WITH DEBUG
// ======================
function createTerrain() {
    // Clear previous
    while (terrainGroup.children.length > 0) {
        const child = terrainGroup.children[0];
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
        terrainGroup.remove(child);
    }

    // Group files by folder
    const folderGroups = {};
    files.forEach((file, index) => {
        const folder = file.folder || 'root';
        if (!folderGroups[folder]) folderGroups[folder] = [];
        folderGroups[folder].push({ file, index });
    });

    // Folder positions
    const folderPositions = {};
    const folderGridSize = Math.ceil(Math.sqrt(Object.keys(folderGroups).length));
    Object.keys(folderGroups).forEach((folder, i) => {
        const gridX = i % folderGridSize;
        const gridZ = Math.floor(i / folderGridSize);
        folderPositions[folder] = { x: (gridX - folderGridSize/2)*(GRID_SIZE+2), z: (gridZ - folderGridSize/2)*(GRID_SIZE+2) };
    });

    // Create terrain cells
    Object.keys(folderGroups).forEach(folder => {
        const folderPos = folderPositions[folder];
        const folderFiles = folderGroups[folder];
        const fileGridSize = Math.ceil(Math.sqrt(folderFiles.length));

        folderFiles.forEach((fileData, i) => {
            const file = fileData.file;
            const index = fileData.index;
            file.metrics = file.metrics || { complexity_score: 50, lines:0, functions:0, nesting_depth:0, file_size:0 };
            const complexity = file.metrics.complexity_score ?? 50;

            const x = folderPos.x + (i % fileGridSize - fileGridSize/2)*(CELL_SIZE+CELL_GAP);
            const z = folderPos.z + (Math.floor(i/fileGridSize) - fileGridSize/2)*(CELL_SIZE+CELL_GAP);

            createCell(file, x, z, index);
            debugLog(`Folder: ${folder}, File: ${file.name}, Complexity: ${complexity.toFixed(2)}`);
        });
    });

    // Folder labels
    Object.keys(folderGroups).forEach(folder => {
        const folderPos = folderPositions[folder];
        createFolderLabel(folder, folderPos.x, folderPos.z);
    });

    terrainGroup.position.set(0,0,0);
}

// Debug helper
function debugLog(message) {
    console.log(message);
    const p = document.createElement('div');
    p.textContent = message;
    debugOverlay.appendChild(p);
    debugOverlay.scrollTop = debugOverlay.scrollHeight;
}

// -----------------------
// The rest of createCell, createFolderLabel, events, hover, selection, toggles, UI updates, animate remain unchanged
// -----------------------

// Start app
init();
