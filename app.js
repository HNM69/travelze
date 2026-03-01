/**
 * TravelZe.ai - Client-side state and navigation orchestrator
 * This integrates the real Groq API (Llama 3) for live data generation.
 */

// API key removed for security and because it's no longer used directly in frontend

// --- STATE ---
const State = {
    budget: 0,
    remainingBudget: 0,
    origin: '',
    destinations: [], // Array of destination strings
    startDate: '',
    endDate: '',
    tripDurationDays: 0,
    travelers: 1,
    currentDestIndex: 0,
    currentLocalDay: 1,

    // 0: Search, 1: Loading, 2: Builder, 3: Checkout
    currentView: 0,

    // In builder: 'interCity', 'local', 'hotel', 'returnInterCity'
    currentStepKey: '',

    // Holds the AI parsed JSON data
    aiItinerary: null,

    // Cart holding selected options
    cart: [] // { type: 'Flight', title: 'NY to Paris', price: 400, details: ... }
};

// --- MOCK DATA GENERATORS ---
const MockData = {
    // Generates generic transport options sorting ascending by price
    generateInterCity(from, to, maxPrice) {
        const base = Math.floor(Math.random() * 4000) + 1500; // Base Rs 1500 to 5500

        // Rudimentary offline fallback check for international travel
        const fParts = from.split(',');
        const tParts = to.split(',');
        const fCountry = fParts.length > 1 ? fParts[fParts.length - 1].trim().toLowerCase() : '';
        const tCountry = tParts.length > 1 ? tParts[tParts.length - 1].trim().toLowerCase() : '';

        // Only assume international if explicitly provided with different country names.
        // Otherwise, assume domestic to show a variety of transport options.
        const isInternational = (fCountry && tCountry && fCountry !== tCountry);

        let opts = [
            { id: 'f1', type: 'Flight', provider: 'MakeMyTrip Deals', price: (base + 6000) * State.travelers, time: '2h 30m', icon: 'fa-plane' },
            { id: 'f2', type: 'Flight', provider: 'Goibibo Flights', price: (base + 3000) * State.travelers, time: '3h 0m', icon: 'fa-plane' }
        ];

        if (isInternational) {
            opts.push({ id: 'f3', type: 'Flight', provider: 'MakeMyTrip International', price: (base + 8000) * State.travelers, time: '4h 15m', icon: 'fa-plane' });
            opts.push({ id: 'f4', type: 'Flight', provider: 'Goibibo Premium', price: (base + 4500) * State.travelers, time: '5h 0m', icon: 'fa-plane' });
        } else {
            opts.push({ id: 't1', type: 'Train', provider: 'MakeMyTrip Trains', price: (base + 1000) * State.travelers, time: '6h 45m', icon: 'fa-train' });
            opts.push({ id: 'b1', type: 'Bus', provider: 'redBus', price: (base - 500 > 500 ? base - 500 : 800) * State.travelers, time: '12h 00m', icon: 'fa-bus' });
        }

        return opts.filter(o => o.price <= maxPrice).sort((a, b) => a.price - b.price);
    },

    generateLocal(city, maxPrice) {
        const opts = [
            { id: 'l1', type: 'Public Transport', provider: 'City Pass', price: 1000 * State.travelers, details: 'Suggested Routes: Bus 42, Metro Line A', icon: 'fa-train-tram' },
            { id: 'l2', type: 'Rental Bike', provider: 'SpinCity', price: 2000 * State.travelers, details: '24h access, docking stations everywhere', icon: 'fa-bicycle' },
            { id: 'l3', type: 'Rental Car', provider: 'ZoomCars', price: 5000, details: 'Economy sized, self-drive (Total cost regardless of travelers)', icon: 'fa-car' },
            { id: 'l4', type: 'Hourly Cabs', provider: 'CabHire', price: 8000, details: 'Chauffeur driven, 8h package (Total cost regardless of travelers)', icon: 'fa-taxi' }
        ];
        return opts.filter(o => o.price <= maxPrice).sort((a, b) => a.price - b.price);
    },

    generateHotels(city, maxPrice) {
        // Typically one room fits 2 people, calculate rooms needed.
        const roomsNeeded = Math.ceil(State.travelers / 2);
        const base = Math.floor(Math.random() * 2000) + 1000; // Bed / cheap room base
        const nights = State.destinations[State.currentDestIndex]?.nights || 1;
        const opts = [
            { id: 'h1', type: 'Hotel', provider: 'Goibibo Budget', price: (base * nights) * State.travelers, time: `${nights} Nights`, details: 'Per bed pricing', icon: 'fa-bed' },
            { id: 'h2', type: 'Hotel', provider: 'MakeMyTrip Stays', price: ((base + 1500) * nights) * roomsNeeded, time: `${nights} Nights`, details: `${roomsNeeded} Room(s)`, icon: 'fa-bed' },
            { id: 'h3', type: 'Hotel', provider: 'Goibibo Premium', price: ((base + 5000) * nights) * roomsNeeded, time: `${nights} Nights`, details: `${roomsNeeded} Room(s)`, icon: 'fa-hotel' },
            { id: 'h4', type: 'Hotel', provider: 'MakeMyTrip Luxury', price: ((base + 15000) * nights) * roomsNeeded, time: `${nights} Nights`, details: `${roomsNeeded} Room(s)`, icon: 'fa-spa' }
        ];
        return opts.filter(o => o.price <= maxPrice).sort((a, b) => a.price - b.price);
    }
};

// --- DOM ELEMENTS & RENDERERS ---
const DOM = {
    root: document.getElementById('app-root'),
    templates: {
        search: document.getElementById('view-search'),
        loading: document.getElementById('view-loading'),
        builderShell: document.getElementById('view-builder-shell'),
        cardOption: document.getElementById('card-option'),
        checkout: document.getElementById('view-checkout')
    }
};

// Main render function
function render() {
    DOM.root.innerHTML = '';

    if (State.currentView === 0) {
        renderSearchView();
    } else if (State.currentView === 1) {
        renderLoadingView();
    } else if (State.currentView === 2) {
        renderBuilderView();
    } else if (State.currentView === 3) {
        renderCheckoutView();
    }
}

function renderSearchView() {
    const clone = DOM.templates.search.content.cloneNode(true);
    const form = clone.getElementById('search-form');
    const container = clone.getElementById('destinations-container');
    const addBtn = clone.getElementById('btn-add-search-dest');

    let destCount = 1;

    addBtn.addEventListener('click', () => {
        const div = document.createElement('div');
        div.className = 'input-group dest-group slide-in-up';
        div.style.flexDirection = 'row';
        div.style.flexWrap = 'wrap';
        div.style.gap = 'var(--spacing-xs)';
        div.style.width = '100%';
        div.innerHTML = `
            <div style="flex: 2; min-width: 150px; display: flex; flex-direction: column; gap: var(--spacing-xs);">
                <label for="destination-${destCount}"><i class="fa-solid fa-map-pin"></i> Destination ${destCount + 1}</label>
                <input type="text" id="destination-${destCount}" class="dest-input" placeholder="e.g. Rome" required autocomplete="off">
            </div>
            <div style="flex: 1; min-width: 120px; display: flex; flex-direction: column; gap: var(--spacing-xs);">
                <label for="start-date-${destCount}">Start</label>
                <input type="date" id="start-date-${destCount}" class="dest-start" required>
            </div>
            <div style="flex: 1; min-width: 120px; display: flex; flex-direction: column; gap: var(--spacing-xs);">
                <label for="end-date-${destCount}">End</label>
                <input type="date" id="end-date-${destCount}" class="dest-end" required>
            </div>
        `;
        container.appendChild(div);
        destCount++;
    });

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        State.origin = document.getElementById('origin').value;

        // Collect all dynamic destinations with dates
        const destGroups = document.querySelectorAll('.dest-group');
        State.destinations = [];
        State.tripDurationDays = 0;

        for (let group of destGroups) {
            const name = group.querySelector('.dest-input').value.trim();
            const startStr = group.querySelector('.dest-start').value;
            const endStr = group.querySelector('.dest-end').value;

            if (name !== '') {
                const start = new Date(startStr);
                const end = new Date(endStr);
                const nights = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24))); // minimum 1 night

                if (nights <= 0 || isNaN(nights)) {
                    alert(`End date must be after start date for ${name}.`);
                    return;
                }

                State.destinations.push({
                    name: name,
                    start: startStr,
                    end: endStr,
                    nights: nights
                });
                State.tripDurationDays += nights;
            }
        }

        if (State.destinations.length === 0) {
            alert("Please add at least one destination.");
            return;
        }

        State.travelers = parseInt(document.getElementById('travelers').value) || 1;
        State.budget = parseFloat(document.getElementById('budget').value);
        State.remainingBudget = State.budget;

        State.currentView = 1; // Loading
        render();
        startAILoadingSequence();
    });

    DOM.root.appendChild(clone);

    // Ensure videos autoplay after being injected from template
    const videos = DOM.root.querySelectorAll('.feature-video');
    videos.forEach(v => {
        v.muted = true;
        // Attempt to play and catch any browser autoplay restrictions
        let playPromise = v.play();
        if (playPromise !== undefined) {
            playPromise.catch(error => console.log("Autoplay prevented:", error));
        }
    });
}

function renderLoadingView() {
    const clone = DOM.templates.loading.content.cloneNode(true);
    DOM.root.appendChild(clone);
}

// --- BACKEND SCRAPER API INTEGRATION ---
async function fetchAIItinerary() {
    console.log("Fetching real-time scraped fares from backend...");

    try {
        const response = await fetch("http://localhost:3000/api/scrape-fares", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                origin: State.origin,
                destinations: State.destinations,
                travelers: State.travelers,
                budget: State.budget
            })
        });

        if (!response.ok) throw new Error("Backend Scraper API failed");

        const data = await response.json();
        console.log("Backend Scraper Response:", data);

        State.aiItinerary = data;

    } catch (error) {
        console.error("Backend Scraper Error:", error);
        alert("Failed to fetch live fares (" + error.message + "). Ensure the Node.js backend is running. Falling back to simulated offline AI data.");
        State.aiItinerary = null; // Trigger fallback
    }
}

async function startAILoadingSequence() {
    let step = 1;

    // Visually update loading steps periodically while we wait for the real API
    const visualInterval = setInterval(() => {
        const prevStepEl = document.getElementById(`load-step-${step}`);
        if (prevStepEl) {
            prevStepEl.classList.remove('active');
            prevStepEl.classList.add('done');
            prevStepEl.innerHTML = `<i class="fa-solid fa-check"></i> ${prevStepEl.innerText}`;
        }
        step++;
        const nextStepEl = document.getElementById(`load-step-${step}`);
        if (nextStepEl) {
            nextStepEl.classList.add('active');
        } else {
            // If visuals finish before API, hold on last step.
            clearInterval(visualInterval);
        }
    }, 800);

    // Call the actual AI. If it fails, the try/catch in fetchAIItinerary handles it.
    await fetchAIItinerary();

    // API complete! Force visuals to finish if they haven't
    clearInterval(visualInterval);
    for (let i = 1; i <= 4; i++) {
        const el = document.getElementById(`load-step-${i}`);
        if (el) {
            el.classList.remove('active');
            el.classList.add('done');
            if (!el.innerHTML.includes('fa-check')) el.innerHTML = `<i class="fa-solid fa-check"></i> ${el.innerText}`;
        }
    }

    setTimeout(() => {
        State.currentView = 2; // Builder
        State.currentStepKey = 'interCity';
        State.currentDestIndex = 0;
        State.currentLocalDay = 1;
        render();
    }, 500);
}

function renderBuilderView() {
    const clone = DOM.templates.builderShell.content.cloneNode(true);
    DOM.root.appendChild(clone);
    updateSidebar();
    renderCurrentStepOptions();
}

function updateSidebar() {
    const remDisplay = document.getElementById('remaining-budget-display');
    const progFill = document.getElementById('budget-progress-fill');

    if (remDisplay && progFill) {
        remDisplay.innerText = `₹${State.remainingBudget.toFixed(2)}`;
        const percent = ((State.budget - State.remainingBudget) / State.budget) * 100;
        progFill.style.width = `${percent}%`;

        if (percent > 85) progFill.className = 'progress-fill danger';
        else if (percent > 60) progFill.className = 'progress-fill warning';
        else progFill.className = 'progress-fill';
    }

    // Render timeline (cart)
    const tlContainer = document.getElementById('trip-timeline');
    if (tlContainer) {
        tlContainer.innerHTML = '';
        State.cart.forEach(item => {
            const el = document.createElement('div');
            el.className = 'timeline-item done';
            el.innerHTML = `
                <div class="tl-title">${item.title}</div>
                <div class="tl-desc">${item.provider} (${item.type})</div>
                <div class="tl-price">₹${item.price.toFixed(2)}</div>
            `;
            tlContainer.appendChild(el);
        });

        // Active indicator placeholder
        const active = document.createElement('div');
        active.className = 'timeline-item active';
        active.innerHTML = `< div class="tl-title" > Selecting Next...</div > `;
        tlContainer.appendChild(active);
    }
}

function renderCurrentStepOptions() {
    const titleEl = document.getElementById('current-step-title');
    const descEl = document.getElementById('current-step-desc');
    const container = document.getElementById('options-container');
    container.innerHTML = '';

    let options = [];
    const currentDest = State.destinations[State.currentDestIndex].name;
    const prevLoc = State.currentDestIndex === 0 ? State.origin : State.destinations[State.currentDestIndex - 1].name;

    if (State.currentStepKey === 'interCity') {
        titleEl.innerText = `Travel to ${currentDest}`;
        descEl.innerText = `Showing AI - generated options from ${prevLoc} to ${currentDest} within budget.`;
        options = State.aiItinerary?.destinations?.[State.currentDestIndex]?.interCity || MockData.generateInterCity(prevLoc, currentDest, State.remainingBudget);

        options.forEach((opt, idx) => {
            container.appendChild(createCard(opt, idx === 0, `Transport to ${currentDest}`));
        });

    } else if (State.currentStepKey === 'local') {
        const nights = State.tripDurationDays > 0 ? Math.max(1, Math.floor(State.tripDurationDays / State.destinations.length)) : 1;
        titleEl.innerText = `Local Transport in ${currentDest} (Day ${State.currentLocalDay} of ${nights})`;
        descEl.innerText = `AI - suggested ways to move around in ${currentDest} on Day ${State.currentLocalDay}.`;
        options = State.aiItinerary?.destinations?.[State.currentDestIndex]?.local || MockData.generateLocal(currentDest, State.remainingBudget);

        options.forEach((opt, idx) => {
            container.appendChild(createCard(opt, idx === 0, `Local in ${currentDest} (Day ${State.currentLocalDay})`));
        });

    } else if (State.currentStepKey === 'hotel') {
        titleEl.innerText = `Accommodation in ${currentDest}`;
        descEl.innerText = `AI - picked stays for your budget.`;
        options = State.aiItinerary?.destinations?.[State.currentDestIndex]?.hotels || MockData.generateHotels(currentDest, State.remainingBudget);

        options.forEach((opt, idx) => {
            container.appendChild(createCard(opt, idx === 0, `Stay at ${currentDest} `));
        });

    } else if (State.currentStepKey === 'decision') {
        titleEl.innerText = `Great choices for ${currentDest}!`;
        descEl.innerText = `You have planned your stay in ${currentDest}. What would you like to do next ? `;
        injectNextStageActions(container);

    } else if (State.currentStepKey === 'returnInterCity') {
        const lastDest = State.destinations[State.destinations.length - 1].name;
        titleEl.innerText = `Return to ${State.origin} `;
        descEl.innerText = `Your journey back home from ${lastDest}.`;
        options = State.aiItinerary?.returnInterCity || MockData.generateInterCity(lastDest, State.origin, State.remainingBudget);

        options.forEach((opt, idx) => {
            container.appendChild(createCard(opt, idx === 0, `Return to ${State.origin} `));
        });
    }

    if (options.length === 0 && State.currentStepKey !== 'decision') {
        container.innerHTML = `< p class="text-danger" > Not enough budget left for this step! Reset and try a higher budget.</p > `;
    }
}

function createCard(data, isCheapest, titleContext) {
    const clone = DOM.templates.cardOption.content.cloneNode(true);
    const card = clone.querySelector('.option-card');

    if (isCheapest) clone.querySelector('.card-badge').classList.remove('hidden');
    clone.querySelector('.provider-name').innerText = data.provider;
    clone.querySelector('.price').innerText = `₹${data.price} `;
    clone.querySelector('.provider-icon i').className = `fa - solid ${data.icon} `;

    const detailsEl = clone.querySelector('.details');
    if (data.details) detailsEl.innerText = data.details;
    else detailsEl.innerText = data.type;

    if (data.time) clone.querySelector('.duration').innerText = data.time;
    else clone.querySelector('.route-info').classList.add('hidden');

    const btn = clone.querySelector('.btn-select-option');
    btn.addEventListener('click', () => {
        handleOptionSelect(data, titleContext);
    });

    return card;
}

function handleOptionSelect(data, titleContext) {
    const isEstimated = (State.currentStepKey === 'local' && data.type.toLowerCase().includes('public'));

    // Add to cart
    State.cart.push({
        title: titleContext,
        provider: data.provider,
        type: data.type,
        price: data.price,
        isEstimated: isEstimated
    });

    if (!isEstimated) {
        State.remainingBudget -= data.price;
    }

    // Advance logic
    if (State.currentStepKey === 'interCity') {
        State.currentStepKey = 'local';
        renderBuilderView(); // re-render layout
    } else if (State.currentStepKey === 'local') {
        const nights = State.destinations[State.currentDestIndex].nights || 1;
        if (State.currentLocalDay < nights) {
            State.currentLocalDay++;
            renderBuilderView();
        } else {
            State.currentStepKey = 'hotel';
            State.currentLocalDay = 1;
            renderBuilderView();
        }
    } else if (State.currentStepKey === 'hotel') {
        State.currentStepKey = 'decision';
        renderBuilderView();
    } else if (State.currentStepKey === 'returnInterCity') {
        State.currentView = 3; // Go checkout
        render();
    }
}

function injectNextStageActions(container) {
    // A special UI block to add a destination or complete trip
    const wrapper = document.createElement('div');
    wrapper.className = 'glass-panel p-4 mt-4 w-100 d-flex gap-2 slide-in-up';
    wrapper.style.gridColumn = '1 / -1';
    wrapper.style.padding = '24px';

    wrapper.innerHTML = `
            < h3 class="mb-3 w-100 font-heading" > What's next?</h3>
                < div class="w-100 d-flex gap-2" >
            <input type="text" id="new-dest-input" class="input-styled" placeholder="Add another city (e.g. Rome)...">
            <button id="btn-add-dest" class="btn btn-outline" style="white-space:nowrap;">+ Add Destination</button>
        </div>
        <div class="divider my-3 w-100"></div>
        <button id="btn-finish-trip" class="btn btn-primary btn-glow w-100 mt-2">Finish & Plan Return Journey <i class="fa-solid fa-plane-arrival ml-2"></i></button>
        `;

    container.appendChild(wrapper);

    document.getElementById('btn-add-dest').addEventListener('click', () => {
        const val = document.getElementById('new-dest-input').value;
        if (val.trim() !== '') {
            State.destinations.push({ name: val.trim(), nights: 2 });
            State.tripDurationDays += 2;
            State.currentDestIndex++;
            State.currentStepKey = 'interCity';
            renderBuilderView();
        }
    });

    document.getElementById('btn-finish-trip').addEventListener('click', () => {
        State.currentStepKey = 'returnInterCity';
        renderBuilderView();
    });
}

function renderCheckoutView() {
    const clone = DOM.templates.checkout.content.cloneNode(true);

    const list = clone.getElementById('checkout-items-list');
    let total = 0;
    let estimatedTotal = 0;

    State.cart.forEach(item => {
        if (item.isEstimated) {
            estimatedTotal += item.price;
        } else {
            total += item.price;
        }

        const row = document.createElement('div');
        row.className = 'checkout-item-row';
        row.innerHTML = `
            <div class="checkout-item-icon"><i class="fa-solid fa-${item.isEstimated ? 'clock' : 'check'}"></i></div>
            <div class="checkout-item-details">
                <div class="checkout-item-title">${item.title} ${item.isEstimated ? '<span class="text-xs text-warning ml-2">(Estimated)</span>' : ''}</div>
                <div class="checkout-item-sub">${item.provider} (${item.type})</div>
            </div>
            <div class="checkout-item-price">₹${item.price.toFixed(2)}</div>
        `;
        list.appendChild(row);
    });

    clone.getElementById('checkout-total-price').innerText = `₹${total.toFixed(2)}`;
    const estimatedSpan = clone.getElementById('checkout-estimated-total');
    if (estimatedSpan) estimatedSpan.innerText = `₹${estimatedTotal.toFixed(2)}`;

    clone.getElementById('checkout-initial-budget').innerText = `₹${State.budget.toFixed(2)}`;

    const form = clone.getElementById('payment-form');
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        alert('Payment successful! Your entire itinerary has been booked simultaneously by TravelZe.ai.');
        // Reset app
        window.location.reload();
    });

    DOM.root.appendChild(clone);
}

// Background Slideshow Logic
function initBackgroundSlideshow() {
    const slides = document.querySelectorAll('.bg-slide');
    if (slides.length === 0) return;
    let currentSlide = 0;
    setInterval(() => {
        slides[currentSlide].classList.remove('active');
        currentSlide = (currentSlide + 1) % slides.length;
        slides[currentSlide].classList.add('active');
    }, 5000); // Change image every 5 seconds
}

// Auth Initialization (Mock Email API Flow)
function initAuth() {
    const loginModal = document.getElementById('login-modal');
    const authForm = document.getElementById('auth-form');
    const toggleSignupBtn = document.getElementById('btn-toggle-signup');
    const authHeaderTitle = document.querySelector('.auth-header h2');
    const authHeaderSubtitle = document.querySelector('.auth-header p');
    const submitBtn = document.querySelector('#auth-form button');

    let isLoginMode = true;

    // Toggle between Login and Signup modes
    if (toggleSignupBtn) {
        toggleSignupBtn.addEventListener('click', (e) => {
            e.preventDefault();
            isLoginMode = !isLoginMode;
            if (isLoginMode) {
                authHeaderTitle.innerText = "Welcome Back";
                authHeaderSubtitle.innerText = "Sign in to plan your next adventure";
                submitBtn.innerHTML = 'Sign In <i class="fa-solid fa-arrow-right-to-bracket"></i>';
                toggleSignupBtn.innerText = "Sign Up";
                toggleSignupBtn.parentElement.firstChild.nodeValue = "Don't have an account? ";
            } else {
                authHeaderTitle.innerText = "Create Account";
                authHeaderSubtitle.innerText = "Join TravelZe to unlock AI itineraries";
                submitBtn.innerHTML = 'Sign Up <i class="fa-solid fa-user-plus"></i>';
                toggleSignupBtn.innerText = "Sign In";
                toggleSignupBtn.parentElement.firstChild.nodeValue = "Already have an account? ";
            }
        });
    }

    // Handle Email API authentication flow
    if (authForm) {
        authForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = document.getElementById('auth-email').value;
            const password = document.getElementById('auth-password').value;

            // Simulating API request to Auth backend (e.g. Firebase, Resend, Auth0)
            const originalBtnHtml = submitBtn.innerHTML;
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Authenticating...';
            submitBtn.disabled = true;

            await new Promise(resolve => setTimeout(resolve, 1200));

            console.log(`[Auth] User authenticated via standard Email API: ${email}`);
            loginModal.classList.add('hidden');

            // Update user avatar to show logged-in state
            const avatar = document.querySelector('.user-avatar');
            if (avatar) {
                avatar.innerHTML = `<span style="font-size: 0.9rem; font-weight: 800; color: white;">${email.charAt(0).toUpperCase()}</span>`;
                avatar.style.background = 'var(--primary-gradient)';
            }
        });
    }

    // Handle Mock Social Logins
    const socialBtns = document.querySelectorAll('.social-login-grid button');
    socialBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
            const provider = btn.innerText.trim();
            const originalHtml = btn.innerHTML;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
            await new Promise(resolve => setTimeout(resolve, 1000));
            console.log(`[Auth] Authenticated via ${provider} OAuth API`);
            loginModal.classList.add('hidden');
        });
    });
}

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    // Initial Render
    render();
    initBackgroundSlideshow();
    initAuth();
});
