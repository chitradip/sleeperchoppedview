// Sleeper League Analyzer script (username-based)
// This script fetches a user's leagues for the current NFL season and allows
// the user to view weekly scoring for any league. It uses the Sleeper API
// exclusively on the client side, so there is no server component.

document.addEventListener('DOMContentLoaded', () => {
  // Grab DOM elements
  const usernameInput = document.getElementById('username');
  const fetchLeaguesBtn = document.getElementById('fetchLeaguesBtn');
  const errorDiv = document.getElementById('error');
  const loadingDiv = document.getElementById('loading');
  const leagueSection = document.getElementById('leagueSection');
  const leaguesList = document.getElementById('leaguesList');
  const matchupSection = document.getElementById('matchupSection');
  const weekSelect = document.getElementById('weekSelect');
  const pointsTableBody = document.querySelector('#pointsTable tbody');
  const leagueHeading = document.getElementById('leagueHeading');
  const refreshBtn = document.getElementById('refreshBtn');

  // Sorting headers
  const pointsHeader = document.getElementById('pointsHeader');
  const projectedHeader = document.getElementById('projectedHeader');

  // State for results and caching
  // currentTeamResults holds the array of team objects with actual and projected points
  let currentTeamResults = [];
  // Cache for player projections keyed by season-week. Each entry maps player_id to an object {points, team}
  const projectionsCache = {};
  // Cache for NFL schedule keyed by season. Each entry is the array of schedule objects for that season.
  const scheduleCache = {};

  // State variables
  let currentSeason = null;
  let currentWeek = 1;
  let selectedLeagueId = null;
  let selectedLeagueName = '';
  let sortColumn = 'points'; // 'points' or 'projected'
  let sortDirection = 'asc'; // 'asc' or 'desc'

  // Reset display to initial state
  function resetDisplay() {
    errorDiv.textContent = '';
    errorDiv.hidden = true;
    leagueSection.hidden = true;
    matchupSection.hidden = true;
    loadingDiv.hidden = true;
    leaguesList.innerHTML = '';
    pointsTableBody.innerHTML = '';
    currentTeamResults = [];
  }

  // Display an error message
  function showError(msg) {
    errorDiv.textContent = msg;
    errorDiv.hidden = false;
  }

  // Fetch the current NFL state to determine season and week
  async function fetchState() {
    try {
      const res = await fetch('https://api.sleeper.app/v1/state/nfl');
      if (!res.ok) {
        throw new Error('Failed to fetch NFL state');
      }
      const data = await res.json();
      // The API returns multiple fields – pick the most appropriate
      currentSeason =
        data.league_season || data.season || String(new Date().getFullYear());
      currentWeek =
        data.display_week || data.week || data.leg || 1;
    } catch (err) {
      // Fall back to the current year and week 1 if the API call fails
      const now = new Date();
      currentSeason = String(now.getFullYear());
      currentWeek = 1;
    }
    // Set the week selector to the current week
    weekSelect.value = currentWeek;
  }

  // Fetch NFL schedule for a given season (regular season). Caches results.
  async function getSchedule(season) {
    if (scheduleCache[season]) {
      return scheduleCache[season];
    }
    try {
      const res = await fetch(
        `https://api.sleeper.app/schedule/nfl/regular/${season}`,
      );
      if (!res.ok) {
        throw new Error(
          `Failed to fetch schedule (status ${res.status}).`,
        );
      }
      const data = await res.json();
      scheduleCache[season] = data;
      return data;
    } catch (err) {
      scheduleCache[season] = [];
      return [];
    }
  }

  // Load state on page load
  fetchState();

  // Click handler for fetching leagues
  fetchLeaguesBtn.addEventListener('click', async () => {
    const username = usernameInput.value.trim();
    resetDisplay();
    if (!username) {
      showError('Please enter a username.');
      return;
    }

    loadingDiv.hidden = false;
    loadingDiv.textContent = 'Fetching leagues…';

    try {
      // Fetch user information to get the user ID
      const userRes = await fetch(
        `https://api.sleeper.app/v1/user/${encodeURIComponent(username)}`,
      );
      if (!userRes.ok) {
        throw new Error(
          `Failed to fetch user information (status ${userRes.status}).`,
        );
      }
      const userData = await userRes.json();
      const userId = userData.user_id;
      if (!userId) {
        throw new Error('User not found.');
      }

      // Fetch the leagues for this user in the current season
      const leaguesRes = await fetch(
        `https://api.sleeper.app/v1/user/${userId}/leagues/nfl/${currentSeason}`,
      );
      if (!leaguesRes.ok) {
        throw new Error(
          `Failed to fetch leagues (status ${leaguesRes.status}).`,
        );
      }
      const leagues = await leaguesRes.json();
      if (!Array.isArray(leagues) || leagues.length === 0) {
        throw new Error(
          'No leagues found for this user in the current season.',
        );
      }

      // Populate the list of leagues
      leagues.forEach((lg) => {
        const li = document.createElement('li');
        li.textContent = lg.name || lg.league_id;
        li.dataset.leagueId = lg.league_id;
        li.dataset.leagueName = lg.name || '';
        li.addEventListener('click', () => {
          // Remove active class from other items
          Array.from(leaguesList.children).forEach((child) =>
            child.classList.remove('active'),
          );
          li.classList.add('active');
          selectedLeagueId = li.dataset.leagueId;
          selectedLeagueName = li.dataset.leagueName;
          displayPoints();
        });
        leaguesList.appendChild(li);
      });

      leagueSection.hidden = false;
      loadingDiv.hidden = true;
    } catch (err) {
      loadingDiv.hidden = true;
      showError(err.message);
    }
  });

  // When the week changes, update the points table for the selected league
  weekSelect.addEventListener('change', () => {
    if (selectedLeagueId) {
      displayPoints();
    }
  });

  // Refresh button handler
  refreshBtn.addEventListener('click', () => {
    if (selectedLeagueId) {
      const week = parseInt(weekSelect.value, 10);
      const season = currentSeason;
      const key = `${season}-${week}`;
      // Clear the projections cache for this week
      if (projectionsCache[key]) {
        delete projectionsCache[key];
      }
      // Re-fetch and display the points
      displayPoints();
    }
  });

  // Click handlers for sorting
  pointsHeader.addEventListener('click', () => {
    if (sortColumn === 'points') {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      sortColumn = 'points';
      sortDirection = 'asc';
    }
    renderTable();
  });

  projectedHeader.addEventListener('click', () => {
    if (sortColumn === 'projected') {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      sortColumn = 'projected';
      sortDirection = 'asc';
    }
    renderTable();
  });

  // Render the table based on the current sort order
  function renderTable() {
    if (!currentTeamResults || currentTeamResults.length === 0) {
      pointsTableBody.innerHTML = '';
      return;
    }

    // Create a copy to sort for display, preserving the original for highlighting
    const displayData = [...currentTeamResults];

    // Sort based on current sort state
    displayData.sort((a, b) => {
      const valA = a[sortColumn];
      const valB = b[sortColumn];
      if (valA < valB) {
        return sortDirection === 'asc' ? -1 : 1;
      }
      if (valA > valB) {
        return sortDirection === 'asc' ? 1 : -1;
      }
      return 0;
    });

    pointsTableBody.innerHTML = '';

    // Update header classes for sort arrows
    pointsHeader.classList.remove('sort-asc', 'sort-desc');
    projectedHeader.classList.remove('sort-asc', 'sort-desc');
    if (sortColumn === 'points') {
      pointsHeader.classList.add(`sort-${sortDirection}`);
    } else {
      projectedHeader.classList.add(`sort-${sortDirection}`);
    }

    displayData.forEach((team, idx) => {
      const tr = document.createElement('tr');
      // Apply cut-line or at-risk classes
      if (team.highlight) {
        tr.classList.add('cut-line');
      } else if (team.atRisk) {
        tr.classList.add('at-risk');
      }
      // Rank column (1-based index)
      const rankTd = document.createElement('td');
      rankTd.textContent = idx + 1;
      tr.appendChild(rankTd);
      // Team name column
      const teamNameTd = document.createElement('td');
      teamNameTd.textContent = team.teamName;
      tr.appendChild(teamNameTd);
      // Owner name column
      const ownerTd = document.createElement('td');
      ownerTd.textContent = team.ownerName;
      tr.appendChild(ownerTd);
      // Actual points column
      const pointsTd = document.createElement('td');
      pointsTd.textContent = team.points.toFixed(2);
      tr.appendChild(pointsTd);
      // Projected points column
      const projTd = document.createElement('td');
      projTd.textContent = team.projected.toFixed(2);
      tr.appendChild(projTd);
      pointsTableBody.appendChild(tr);
    });
  }

  // Fetch and display the weekly points for the currently selected league
  async function displayPoints() {
    const week = parseInt(weekSelect.value, 10);
    if (!week || week < 1) {
      showError('Please enter a valid week number.');
      return;
    }
    // Clear previous results and errors
    pointsTableBody.innerHTML = '';
    errorDiv.hidden = true;
    loadingDiv.hidden = false;
    loadingDiv.textContent = 'Fetching matchup data…';

    try {
      // Fetch matchups for the selected week
      const matchupsRes = await fetch(
        `https://api.sleeper.app/v1/league/${selectedLeagueId}/matchups/${week}`,
      );
      if (!matchupsRes.ok) {
        throw new Error(
          `Failed to fetch matchups (status ${matchupsRes.status}).`,
        );
      }
      const matchups = await matchupsRes.json();

      // Fetch users in the league
      const usersRes = await fetch(
        `https://api.sleeper.app/v1/league/${selectedLeagueId}/users`,
      );
      if (!usersRes.ok) {
        throw new Error(
          `Failed to fetch users (status ${usersRes.status}).`,
        );
      }
      const users = await usersRes.json();

      // Fetch rosters to map roster_id to owner_id
      const rostersRes = await fetch(
        `https://api.sleeper.app/v1/league/${selectedLeagueId}/rosters`,
      );
      if (!rostersRes.ok) {
        throw new Error(
          `Failed to fetch rosters (status ${rostersRes.status}).`,
        );
      }
      const rosters = await rostersRes.json();

      // Build a map of user_id to display info
      const userMap = new Map();
      users.forEach((u) => {
        const displayName = u.display_name || u.username;
        const teamName =
          u.metadata && u.metadata.team_name
            ? u.metadata.team_name
            : displayName;
        userMap.set(u.user_id, { displayName, teamName });
      });

      // Build a map of roster_id to owner_id
      const rosterOwnerMap = new Map();
      rosters.forEach((r) => {
        rosterOwnerMap.set(r.roster_id, r.owner_id);
      });

      // Combine matchups data with owner/user information
      // Prepare projections for the given season and week
      const season = currentSeason;
      const key = `${season}-${week}`;
      let projectionMap = projectionsCache[key];
      if (!projectionMap) {
        // Build query string for positions
        const positions = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
        const positionParams = positions
          .map((pos) => `position[]=${encodeURIComponent(pos)}`)
          .join('&');
        const projRes = await fetch(
          `https://api.sleeper.app/projections/nfl/${season}/${week}?season_type=regular&${positionParams}`,
        );
        if (projRes.ok) {
          const projData = await projRes.json();
          projectionMap = new Map();
          projData.forEach((player) => {
            const stats = player.stats || {};
            // Use PPR if available, else half PPR, else standard, else 0
            const ppr = parseFloat(stats.pts_ppr);
            const halfPpr = parseFloat(stats.pts_half_ppr);
            const std = parseFloat(stats.pts_std);
            let projPoints = 0;
            if (!isNaN(ppr)) {
              projPoints = ppr;
            } else if (!isNaN(halfPpr)) {
              projPoints = halfPpr;
            } else if (!isNaN(std)) {
              projPoints = std;
            }
            // Determine the player's team: some projections include team or nested player.team
            let team = '';
            if (player.team) {
              team = player.team;
            } else if (player.player && player.player.team) {
              team = player.player.team;
            }
            projectionMap.set(player.player_id, { points: projPoints, team });
          });
          projectionsCache[key] = projectionMap;
        } else {
          // If projection fetch fails, default to empty map
          projectionMap = new Map();
          projectionsCache[key] = projectionMap;
        }
      }

      // Fetch schedule for this season
      const schedule = await getSchedule(season);

      // Combine matchups data with owner/user information and compute projections
      const teamResults = matchups.map((m) => {
        const rosterId = m.roster_id;
        const ownerId = rosterOwnerMap.get(rosterId);
        const owner = userMap.get(ownerId) || {
          displayName: 'Unknown',
          teamName: 'Unknown',
        };
        const pts = typeof m.points === 'number' ? m.points : 0;
        // Sum projected points for starters and collect teams for status check
        let projTotal = 0;
        let allPlayed = true;
        if (Array.isArray(m.starters)) {
          m.starters.forEach((playerId) => {
            const entry = projectionMap.get(playerId);
            let proj = 0;
            let playerTeam = '';
            if (entry) {
              proj = entry.points;
              playerTeam = entry.team;
            }
            projTotal += proj;
            // Determine if this player's game has completed
            if (playerTeam) {
              // Find the schedule entry for this team and week
              const game = schedule.find(
                (g) =>
                  g.week === week &&
                  (g.home === playerTeam || g.away === playerTeam),
              );
              if (!game || game.status !== 'complete') {
                allPlayed = false;
              }
            } else {
              // Without team info, assume not played
              allPlayed = false;
            }
          });
        }
        return {
          rosterId,
          ownerName: owner.displayName,
          teamName: owner.teamName,
          points: pts,
          projected: projTotal,
          allPlayed,
        };
      });

      // Filter out teams with projected total equal to 0
      const filtered = teamResults.filter((t) => (t.projected || 0) > 0);

      // Determine the lowest points among teams whose entire starting lineup has played
      let lowestPlayedPoints = Infinity;
      filtered.forEach((t) => {
        if (t.allPlayed && t.points < lowestPlayedPoints) {
          lowestPlayedPoints = t.points;
        }
      });

      // Sort ascending by actual points. If points are equal, break ties by projected points.
      filtered.sort((a, b) => {
        if (a.points === b.points) {
          return a.projected - b.projected;
        }
        return a.points - b.points;
      });

      // Mark teams for highlighting. First, clear any previous flags.
      filtered.forEach((t) => {
        t.highlight = false;
        t.atRisk = false;
      });

      // Identify the cut-line team: the one with all starters played and the lowest points
      let cutLineIndex = -1;
      if (lowestPlayedPoints < Infinity) {
        for (let i = 0; i < filtered.length; i++) {
          const t = filtered[i];
          if (t.allPlayed && t.points === lowestPlayedPoints) {
            t.highlight = true;
            cutLineIndex = i;
            break;
          }
        }
      }

      // Identify at-risk teams: up to three teams with the lowest projected points but only if they
      // have fewer points than the cut-line team. Only compute if a cut-line exists.
      {
        const cutLinePoints = lowestPlayedPoints;
        // Candidates are teams with fewer actual points than the cut-line, excluding the cut-line itself
        const riskCandidates = filtered
          .filter((t) => t.points < cutLinePoints)
          .sort((a, b) => a.projected - b.projected);
        // Highlight up to three of them
        for (let i = 0; i < riskCandidates.length && i < 3; i++) {
          riskCandidates[i].atRisk = true;
        }
      }

      // Save to global state
      currentTeamResults = filtered;
      // Update the heading to show the league name and week
      leagueHeading.textContent = selectedLeagueName
        ? `${selectedLeagueName} – Week ${week}`
        : `League ${selectedLeagueId} – Week ${week}`;
      // Hide loading and show matchup section
      loadingDiv.hidden = true;
      matchupSection.hidden = false;
      // Set default sort before first render
      sortColumn = 'points';
      sortDirection = 'asc';
      renderTable();
    } catch (err) {
      loadingDiv.hidden = true;
      showError(err.message);
    }
  }
});
