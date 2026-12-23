// Best-effort blocking of phone numbers, emails and addresses in chat.
// This is a deterrent, not a security boundary: spelled-out numbers, images and
// creative spacing still get through.

// Dates are normal chat and must not be mistaken for phone numbers.
const DATES = /\b(?:(?:0?[1-9]|[12]\d|3[01])[-/](?:0?[1-9]|1[0-2])[-/]20\d\d|20\d\d[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01]))\b/g;
const PHONE = /\+?\d[\d\s\-]{7,14}\d/;
const EMAIL = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/;

// "12 MG Road", "221, 5th Main Road". A space or comma must follow the number, so "1st" is not "1 St".
const NOT_A_PLACE_WORD = '(?!(?:day|days|hour|hours|hr|hrs|min|mins|minutes|week|weeks|month|months|km|kms|rs|rupees|on|in|at|the|a|an|to|of|for|from|is|and|or)\\b)';
const NUMBER_THEN_STREET = new RegExp(
  `\\b\\d+[a-z]?(?:\\s*[,/]\\s*|\\s+)(?:${NOT_A_PLACE_WORD}[a-z0-9.]+\\s+){0,3}(?:street|st|road|rd|avenue|ave|lane|ln|colony|nagar|gali|mohalla|chowk|marg)\\b`, 'i');
// "3rd floor", "2nd cross"
const FLOOR = /\b\d+\s*(?:st|nd|rd|th)\s+(?:floor|cross|main)\b/i;
// "flat 402", "sector 62", "house no. 5". "block 2 days" and "flat 50% off" are not addresses.
const LABEL_THEN_NUMBER = /\b(?:flat|house|h\.?\s?no|plot|sector|block|gali|door)\s*(?:no\.?|number|#)?\s*[-:]?\s*\d+[a-z]?\b(?!\s*(?:%|days?\b|hours?\b|hrs?\b|weeks?\b|units?\b|pieces?\b|rs\b|rupees\b|off\b))/i;

function containsBlockedContent(text) {
  return EMAIL.test(text)
    || PHONE.test(text.replace(DATES, ' '))
    || [NUMBER_THEN_STREET, FLOOR, LABEL_THEN_NUMBER].some(p => p.test(text));
}

module.exports = { containsBlockedContent };
