const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    file = path.join(dir, file);
    const stat = fs.statSync(file);
    if (stat && stat.isDirectory()) {
      results = results.concat(walk(file));
    } else if (file.endsWith('.js')) {
      results.push(file);
    }
  });
  return results;
}

const files = walk('./src');
let changedCount = 0;
files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  // Use a regex to match most common emojis and the specific ones used in the output
  let newContent = content.replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{2B50}\u{23F3}\u{231A}\u{231B}\u{1F4E6}\u{1F680}\u{1F9EA}\u{1F4DD}\u{1F4CB}\u{1F5C2}\u{1F4D6}\u{270F}\u{1F41B}\u{1F3D4}\u{1F517}\u{1F4CA}\u{1F916}\u{1F9E0}\u{26A0}\u{2705}\u{1F50C}\u{FE0F}]/gu, '');
  
  if (content !== newContent) {
    fs.writeFileSync(file, newContent, 'utf8');
    console.log('Removed emojis from: ' + file);
    changedCount++;
  }
});
console.log('Total files changed: ' + changedCount);
