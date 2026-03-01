const express = require('express');
const cors = require('cors');
const { scrapeRedBus, scrapeMakeMyTripFlights } = require('./scraper');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// Real-time Scraper Endpoint using Puppeteer
app.post('/api/scrape-fares', async (req, res) => {
    const { origin, destinations, travelers } = req.body;

    console.log(`[Backend] Received real scraping request for ${travelers} travelers from ${origin}...`);

    const responseData = { destinations: [], returnInterCity: [] };

    // Loop through destinations and scrape for each leg
    for (let i = 0; i < destinations.length; i++) {
        const dest = destinations[i];
        const prevLoc = i === 0 ? origin : destinations[i - 1].name;

        console.log(`[Backend] Scraping fares from ${prevLoc} to ${dest.name}...`);

        // Launch real scraping tasks concurrently
        const [flights, buses] = await Promise.all([
            scrapeMakeMyTripFlights(prevLoc, dest.name, travelers),
            scrapeRedBus(prevLoc, dest.name, travelers)
        ]);

        const nights = dest.nights || 1;

        // Local Transport (Hard to scrape universally, using fixed estimates based on travelers)
        const local = [
            { id: `l1_${i}`, type: 'Public Transport', provider: 'City Metro/Bus', price: 800 * travelers, details: 'Estimated public transit', icon: 'fa-train-tram' },
            { id: `l2_${i}`, type: 'Rental Bike', provider: 'Local Rentals', price: 1500 * travelers, details: '24h access', icon: 'fa-bicycle' },
            { id: `l3_${i}`, type: 'Rental Car', provider: 'ZoomCars', price: 4500, details: 'Economy sized', icon: 'fa-car' },
            { id: `l4_${i}`, type: 'Hourly Cabs', provider: 'MakeMyTrip Cabs', price: 7000, details: 'Chauffeur driven', icon: 'fa-taxi' }
        ];

        // Hotels (Using fixed estimates for the demo due to scraper block risks, but branded)
        const roomsNeeded = Math.ceil(travelers / 2);
        const base = Math.floor(Math.random() * 2000) + 1000;
        const hotels = [
            { id: `h1_${i}`, type: 'Hotel', provider: 'Goibibo Budget Stays', price: (base * nights) * travelers, time: `${nights} Nights`, details: 'Per bed pricing', icon: 'fa-bed' },
            { id: `h2_${i}`, type: 'Hotel', provider: 'MakeMyTrip Hotels', price: ((base + 1500) * nights) * roomsNeeded, time: `${nights} Nights`, details: `${roomsNeeded} Room(s)`, icon: 'fa-bed' },
            { id: `h3_${i}`, type: 'Hotel', provider: 'Goibibo Premium', price: ((base + 5000) * nights) * roomsNeeded, time: `${nights} Nights`, details: `${roomsNeeded} Room(s)`, icon: 'fa-hotel' }
        ];

        responseData.destinations.push({
            name: dest.name,
            interCity: [...flights, ...buses],
            local,
            hotels
        });
    }

    // Return leg to origin
    const lastDest = destinations[destinations.length - 1].name;
    console.log(`[Backend] Scraping return fares from ${lastDest} to ${origin}...`);

    const [returnFlights, returnBuses] = await Promise.all([
        scrapeMakeMyTripFlights(lastDest, origin, travelers),
        scrapeRedBus(lastDest, origin, travelers)
    ]);

    responseData.returnInterCity = [...returnFlights, ...returnBuses];

    res.json(responseData);
});

app.listen(PORT, () => {
    console.log(`Backend Scraper Server running on http://localhost:${PORT}`);
    console.log(`Ready to perform LIVE website scraping.`);
});
