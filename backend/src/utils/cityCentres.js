// Approximate city centres, used for distance search on listings saved without a map location.
const CITY_CENTRES = {
  'delhi': [28.6139, 77.2090], 'new delhi': [28.6139, 77.2090], 'noida': [28.5355, 77.3910], 'greater noida': [28.4744, 77.5040],
  'ghaziabad': [28.6692, 77.4538], 'gurgaon': [28.4595, 77.0266], 'gurugram': [28.4595, 77.0266], 'faridabad': [28.4089, 77.3178],
  'mumbai': [19.0760, 72.8777], 'navi mumbai': [19.0330, 73.0297], 'thane': [19.2183, 72.9781], 'pune': [18.5204, 73.8567],
  'bangalore': [12.9716, 77.5946], 'bengaluru': [12.9716, 77.5946], 'hyderabad': [17.3850, 78.4867], 'chennai': [13.0827, 80.2707],
  'kolkata': [22.5726, 88.3639], 'ahmedabad': [23.0225, 72.5714], 'surat': [21.1702, 72.8311], 'vadodara': [22.3072, 73.1812],
  'jaipur': [26.9124, 75.7873], 'jodhpur': [26.2389, 73.0243], 'udaipur': [24.5854, 73.7125], 'lucknow': [26.8467, 80.9462],
  'kanpur': [26.4499, 80.3319], 'agra': [27.1767, 78.0081], 'varanasi': [25.3176, 82.9739], 'prayagraj': [25.4358, 81.8463],
  'meerut': [28.9845, 77.7064], 'chandigarh': [30.7333, 76.7794], 'mohali': [30.7046, 76.7179], 'ludhiana': [30.9010, 75.8573],
  'amritsar': [31.6340, 74.8723], 'dehradun': [30.3165, 78.0322], 'indore': [22.7196, 75.8577], 'bhopal': [23.2599, 77.4126],
  'nagpur': [21.1458, 79.0882], 'nashik': [19.9975, 73.7898], 'patna': [25.5941, 85.1376], 'ranchi': [23.3441, 85.3096],
  'raipur': [21.2514, 81.6296], 'bhubaneswar': [20.2961, 85.8245], 'guwahati': [26.1445, 91.7362], 'kochi': [9.9312, 76.2673],
  'coimbatore': [11.0168, 76.9558], 'mysore': [12.2958, 76.6394], 'visakhapatnam': [17.6868, 83.2185], 'goa': [15.4909, 73.8278],
};

// Great-circle distance in kilometres
const distanceKm = (lat1, lng1, lat2, lng2) => {
  const rad = (d) => d * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
};

const citiesWithin = (lat, lng, radiusKm) => Object.keys(CITY_CENTRES)
  .filter(name => distanceKm(lat, lng, ...CITY_CENTRES[name]) <= radiusKm);

module.exports = { citiesWithin };
