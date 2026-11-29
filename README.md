# 🌿 AeroWise AI
### Your Intelligent Companion for Cleaner Air and Healthier Everyday Choices

AeroWise AI is an AI-assisted urban air quality platform that helps individuals understand air pollution, make informed daily decisions, and adopt healthier, more sustainable lifestyles.

## ✨ Features

- 🌍 **Air Quality Dashboard** – Location-based air quality information, pollutant insights, and forecast visualizations.
- 🤖 **AI Air Quality Assistant** – Conversational assistance and contextual air pollution guidance.
- 📅 **Personalized Daily Planner** – Activity recommendations based on available air quality information and lifestyle preferences.
- 🏠 **Indoor Air Quality Advisor** – Questionnaire-based indoor pollution assessment and practical recommendations.
- ♻️ **Green Alternatives Finder** – Sustainable alternatives to everyday habits with affordability and adoption comparisons.

## 🛠️ Technology Stack

- **Frontend:** React, TypeScript, Tailwind CSS
- **Backend:** Node.js, Express.js
- **Generative AI:** Google Gemini API
- **Development Platform:** Google AI Studio
- **Environmental Data:** Open-Meteo Air Quality API
- **Build Tool:** Vite
- **Visualizations:** Recharts
- **Icons:** Lucide React

## 🏗️ Architecture

```text
User
  |
  v
React Frontend
  |
  +------> Open-Meteo API
  |          |
  |          v
  |      Air Quality Data
  |
  v
Express Backend
  |
  v
Gemini API
  |
  v
AI-Powered Explanations
```

## 🚀 Getting Started

### Prerequisites
- Node.js
- npm
- Google Gemini API key (for Gemini-powered features)

### Installation

**1. Clone the repository**

```bash
git clone https://github.com/YOUR_USERNAME/AeroWise-AI.git
```

**2. Navigate to the project**

```bash
cd AeroWise-AI
```

**3. Install dependencies**

```bash
npm install
```

**4. Configure environment variables**

Create a `.env` file in the project root:

```env
GEMINI_API_KEY=your_gemini_api_key
```

**5. Start the development server**

```bash
npm run dev
```

**6. Build for production**

```bash
npm run build
```

## 🌐 Data Source & Transparency

AeroWise AI uses the Open-Meteo Air Quality API for environmental information.

Air quality values may be based on atmospheric models and forecasts rather than direct measurements from nearby physical monitoring stations. Actual local conditions may differ from displayed estimates.

## 🔐 Security & Reliability

- API credentials are configured through server-side environment variables.
- Backend requests include input validation and sanitization.
- AI service errors are handled gracefully.
- Rule-based fallback mechanisms support essential functionality when the AI service is unavailable.

**Never commit `.env` files or API keys to the public repository.**

## 🔮 Future Enhancements

- Environmental impact and carbon footprint calculator.
- Integration with official air quality monitoring stations.
- Multilingual AI assistance.
- More granular location-based insights.
- Community-level air quality awareness features.

## 🎯 Project Information

| Category | Details |
|---|---|
| Project | AeroWise AI |
| Domain | Generative AI & Environmental Technology |
| AI Service | Google Gemini API |
| Development Platform | Google AI Studio |
| Environmental Data | Open-Meteo API |

## ⚠️ Disclaimer

AeroWise AI is an environmental awareness and decision-support application. It does not replace official air quality monitoring, professional medical advice, or emergency guidance. Indoor recommendations are based on user-provided information and do not represent actual sensor measurements.

---

**AeroWise AI — Understand the Air. Improve Your Choices.** 🌱
