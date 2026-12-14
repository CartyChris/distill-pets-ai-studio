export const NPC_CHARACTERS = {
  reviewer: {
    title: 'Pip the Reviewer', pet: 'raccoon', outfit: 'shades', color: '#e6dcef', setting: 'The Ruins of Almost',
    greeting: 'Welcome to the Ruins of Almost! I keep a shelf for things that look finished until you try them. Have you brought something for my tiny magnifying glass?',
    topic: 'How do I review a result?',
    tip: 'Put the original request beside the result. Tick off each requirement, then pick one claim or behavior you can check yourself. Write down whatever still needs checking.',
    challenge: 'A guide says the garden timer works after a refresh. What would you check?',
    choices: [
      ['Run the timer and refresh', 'That will tell you something. Note the time before refreshing, then check what the timer displays afterward. A small test can catch a big “almost.”'],
      ['Read the explanation again', 'The explanation tells you what to expect. Try refreshing while the timer runs, and write down whether the displayed time stays correct.'],
    ],
    action: { id: 'review', label: 'Open the evaluation lab' },
  },
  archivist: {
    title: 'Sage the Archivist', pet: 'owl', outfit: 'wizard', color: '#dcdfee', setting: 'The Open-Air Archive',
    greeting: 'Shh, the index cards are napping. Before we file a claim, let’s see which source it came from.',
    topic: 'How do I check a citation?',
    tip: 'Open the page and find the passage that supports the claim. Check the author, date, and scope. A reliable source can still be the wrong source for a specific claim.',
    challenge: 'Your answer gives a precise number, and the link goes to an organization’s home page. What goes on the index card?',
    choices: [
      ['Find the original report', 'Good. Record the page or table where the number appears and what it measures. If the method matters, file a note about it too.'],
      ['File the home page', 'Keep the home page as a lead. Leave the number unverified until a report or dataset actually provides it.'],
    ],
    action: { id: 'research', label: 'Plan a source-checking outing' },
  },
  builder: {
    title: 'Tinker the Builder', pet: 'bear', outfit: 'scarf', color: '#f2dfc4', setting: 'The Mossy Makerspace',
    greeting: 'I built a door with a beautiful handle. Forgot the hinge. Want to help me make something that actually opens?',
    topic: 'Where should I start building?',
    tip: 'Start with one small interaction that a person can try. Name its starting state, what the person does, and what they should see afterward.',
    challenge: 'The new gate button works with a mouse. What belongs on the workbench next?',
    choices: [
      ['Try it with only the keyboard', 'Exactly. Find the button using Tab, look for a visible focus indicator, then try Enter and Space. Check that the same gate opens.'],
      ['Paint the button green', 'The paint can help people spot it. Before declaring it ready, make sure a keyboard user can reach it and open the gate.'],
    ],
    action: { id: 'build', label: 'Plan a small build' },
  },
  courier: {
    title: 'Poco the Courier', pet: 'penguin', outfit: 'bow', color: '#d6e9eb', setting: 'The Returning Harbor',
    greeting: 'Special delivery! My satchel has room for the actual thing we brought home and a note about what still needs doing.',
    topic: 'What should a handoff include?',
    tip: 'Link to the deliverable, say what it is ready for, and name any open checks. Someone picking it up tomorrow should know exactly where to start.',
    challenge: 'You’re handing off a project whose mobile layout is still untested. What do you write?',
    choices: [
      ['Link the project and name the open check', 'That will travel well. Add which page needs checking and the smallest screen size the project is supposed to support.'],
      ['Say “Everything is ready”', 'Try “Desktop checked. Phone layout still needs a pass.” Now the next person knows what they can use and where to lend a hand.'],
    ],
    action: { id: 'results', label: 'Open the outing results' },
  },
  guide: {
    title: 'Fern the Trail Guide', pet: 'deer', outfit: 'flowers', color: '#dae8ce', setting: 'Curiosity Camp',
    greeting: 'Here’s a pocket map. It only has room for one goal, so let’s pick the thing you most want to bring home.',
    topic: 'How do I give a clearer task?',
    tip: 'Say who it’s for, what they need to do next, and what a good result contains. Keep the working conditions and constraints close to the goal.',
    challenge: 'Which request gives the expedition a destination?',
    choices: [
      ['Write a beginner’s plan with a daily 15-minute exercise', 'The audience, time limit, and format are all right there. Pick a topic and your companions will have a clear trail.'],
      ['Tell me all about learning', 'That could cover the whole map. Pick an audience and one result they can use, such as a one-week practice plan.'],
    ],
    action: { id: 'plan', label: 'Open the outing planner' },
  },
  chipkeeper: {
    title: 'Moss the Chip Keeper', pet: 'frog', outfit: 'crown', color: '#d6e8cf', setting: 'The Chip Garden',
    greeting: 'Careful where you hop! Those chips hold recipes for a useful approach. A fresh task tells us whether a recipe travels.',
    topic: 'When is a chip ready to share?',
    tip: 'Review the instructions and examples, then try a fresh task that calls for the same skill. Compare the result with the base model using the same prompt.',
    challenge: 'A chip reproduces its training example perfectly. What should you try next?',
    choices: [
      ['Give both models a fresh example', 'Good experiment. Decide how you’ll judge both answers, then try a different topic that needs the same technique.'],
      ['Ask it to repeat the same answer', 'That can show whether the example is followed. Choose a fresh task to see whether the same technique works away from the original example.'],
    ],
    action: { id: 'chips', label: 'Open model chips' },
  },
  observer: {
    title: 'Lumi the Observer', pet: 'cat', outfit: 'phones', color: '#f1dce5', setting: 'The Flower Classroom',
    greeting: 'I heard the teacher’s example all the way from the daisies. Now I’d like to see the student try it.',
    topic: 'How do I check what the student learned?',
    tip: 'Ask for an independent attempt on a different topic. Then give feedback on the specific technique you wanted the student to use.',
    challenge: 'The teacher explains a web request using a library. Which practice task checks whether the student can make a helpful analogy?',
    choices: [
      ['Explain a different idea with a new analogy', 'Give that a try. Ask the student to show how the analogy fits the mechanism, then name one place where it breaks down.'],
      ['Repeat the library example word for word', 'That can check recall. Try a different topic and let the student choose the analogy, so you can see how they apply the technique.'],
    ],
    action: { id: 'practice', label: 'Plan a student practice outing' },
  },
};

export const NPC_OUTING_PLANS = {
  research: {
    kind: 'research',
    goal: 'Find three reliable sources about how urban trees affect heat. For each claim, cite the specific passage or table that supports it and explain one limit of the evidence.',
  },
  build: {
    kind: 'code',
    goal: 'Build a tiny garden timer. Let me start and reset it with a mouse or keyboard. Show the remaining time and describe how I can check the timer at a phone width.',
  },
  practice: {
    kind: 'teach',
    goal: 'Demonstrate how to explain a technical idea with a concrete analogy. Have the student explain a different idea with their own analogy, then give feedback on where the analogy works and where it breaks down.',
    skill: 'Create and evaluate concrete analogies for technical ideas.',
  },
};
