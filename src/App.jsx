import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Clock3, Droplet,
  Award, Heart, HeartHandshake, Hospital, LogOut, MapPin, Menu, Plus, QrCode, Search, ShieldCheck,
  Sparkles, Users, X,
} from "lucide-react";
import { api, setToken } from "./api.js";
import { QRCodeSVG } from "qrcode.react";

const MapPanel = lazy(() => import("./MapPanel.jsx"));

const groups = ["Any", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const rareGroups = ["AB-", "B-", "O-"];
const bloodCompatibility = [
  { group: "O−", canGive: "Everyone", canReceive: "O−" },
  { group: "O+", canGive: "O+, A+, B+, AB+", canReceive: "O−, O+" },
  { group: "A−", canGive: "A−, A+, AB−, AB+", canReceive: "O−, A−" },
  { group: "A+", canGive: "A+, AB+", canReceive: "O−, O+, A−, A+" },
  { group: "B−", canGive: "B−, B+, AB−, AB+", canReceive: "O−, B−" },
  { group: "B+", canGive: "B+, AB+", canReceive: "O−, O+, B−, B+" },
  { group: "AB−", canGive: "AB−, AB+", canReceive: "O−, A−, B−, AB−" },
  { group: "AB+", canGive: "AB+", canReceive: "Everyone" },
];

const blankDonor = { name: "", email: "", password: "", phone: "", age: "", organizationType: "hospital", publicContactPhone: false, bloodGroup: "O+", city: "", area: "", lastDonationAt: "", mapConsent: false, latitude: "", longitude: "" };
const blankRequest = { patientName: "", bloodGroup: "O+", units: 1, hospital: "", city: "", area: "", neededBy: "", urgency: "Urgent", notes: "", latitude: "", longitude: "" };
const blankRequestFilters = { bloodGroup: "Any", city: "", hospital: "", urgency: "Any" };

function dateLabel(date, options = { month: "short", day: "numeric", year: "numeric" }) {
  return date ? new Date(date).toLocaleDateString(undefined, options) : "Not shared";
}

function isCurrentRequest(request, now = new Date()) {
  const neededBy = new Date(request?.neededBy).getTime();
  return request?.verificationStatus !== "removed" &&
    ["Pending", "In Progress"].includes(request?.status) &&
    Number.isFinite(neededBy) &&
    neededBy > new Date(now).getTime();
}

function patientRequestStatusOptions(request) {
  if (request.verificationStatus === "removed" || ["Fulfilled", "Cancelled"].includes(request.status)) return [request.status];
  if (!isCurrentRequest(request)) return [request.status, "Cancelled"];
  return request.status === "Pending"
    ? ["Pending", "In Progress", "Fulfilled", "Cancelled"]
    : ["In Progress", "Fulfilled", "Cancelled"];
}

function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [requests, setRequests] = useState([]);
  const [publicInventory, setPublicInventory] = useState([]);
  const [stockFilters, setStockFilters] = useState({ bloodGroup: "Any", city: "", hospital: "" });
  const [stockQuery, setStockQuery] = useState("");
  const [donors, setDonors] = useState([]);
  const [rareMode, setRareMode] = useState(false);
  const [includeCompatible, setIncludeCompatible] = useState(true);
  const [notifications, setNotifications] = useState([]);
  const [stats, setStats] = useState({ donors: 0, livesImpacted: 0, requests: {} });
  const [filters, setFilters] = useState({ bloodGroup: "Any", city: "", area: "" });
  const [requestFilters, setRequestFilters] = useState(blankRequestFilters);
  const [sortRequestsSoon, setSortRequestsSoon] = useState(false);
  const [view, setView] = useState("home");
  const [modal, setModal] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [authRole, setAuthRole] = useState("donor");
  const [form, setForm] = useState(blankDonor);
  const [requestForm, setRequestForm] = useState(blankRequest);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [mapDonors, setMapDonors] = useState([]);
  const [reportedRequests, setReportedRequests] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [bloodTransfers, setBloodTransfers] = useState({ incoming: [], outgoing: [] });
  const [adminUsers, setAdminUsers] = useState([]);
  const [adminUsersPage, setAdminUsersPage] = useState(1);
  const [adminUsersHasMore, setAdminUsersHasMore] = useState(false);
  const [accountReports, setAccountReports] = useState([]);
  const [adminStats, setAdminStats] = useState(null);
  const [donorBenefits, setDonorBenefits] = useState(null);
  const [recognitionData, setRecognitionData] = useState(null);
  const [heroes, setHeroes] = useState([]);
  const [recognitionReview, setRecognitionReview] = useState(null);
  const [anniversaryAdminData, setAnniversaryAdminData] = useState(null);
  const [pendingDonations, setPendingDonations] = useState([]);
  const [qrRequest, setQrRequest] = useState(null);
  const [emergencyRequestId] = useState(() => new URLSearchParams(window.location.search).get("emergency"));
  const [emergencyRequest, setEmergencyRequest] = useState(null);
  const [emergencyLoading, setEmergencyLoading] = useState(false);
  const [emergencyError, setEmergencyError] = useState("");

  const loadPublic = useCallback(async () => {
    const [requestData, statData, inventoryData, heroData] = await Promise.all([
      api("/requests"),
      api("/requests/stats"),
      api("/inventory"),
      api("/recognition/heroes"),
    ]);
    setRequests(requestData.requests);
    setStats(statData);
    setPublicInventory(inventoryData.inventory);
    setHeroes(heroData.heroes);
  }, []);

  const loadDonors = useCallback(async (useRareMode = rareMode, searchFilters = filters, compatible = includeCompatible) => {
    const query = new URLSearchParams(Object.fromEntries(Object.entries(searchFilters).filter(([, value]) => value)));
    if (useRareMode) query.set("rareOnly", "true");
    query.set("includeCompatible", String(compatible));
    const data = await api(`/donors?${query}`);
    setDonors(data.donors);
  }, [filters, includeCompatible, rareMode]);

  const loadPrivate = useCallback(async () => {
    if (!user) return;
    const [profileData, mine] = await Promise.all([api("/auth/me"), api("/requests/mine")]);
    setProfile(profileData.user);
    setNotifications(mine.notifications || []);
    setRequests((current) => [
      ...current.filter((item) => !mine.requests.some((mineItem) => (mineItem._id || mineItem.id).toString() === item.id.toString())),
      ...mine.requests,
    ]);
    if (user.role === "hospital") {
      const [stock, donationData, transferData] = await Promise.all([
        api("/inventory/mine"),
        user.isVerified ? api("/donations/hospital/pending") : Promise.resolve({ donations: [] }),
        user.isVerified ? api("/inventory/transfers/mine") : Promise.resolve({ incoming: [], outgoing: [] }),
      ]);
      setInventory(stock.inventory);
      setPendingDonations(donationData.donations);
      setBloodTransfers(transferData);
    }
    if (user.role === "donor") {
      const [benefits, recognition] = await Promise.all([api("/donations/mine"), api("/recognition/me")]);
      setDonorBenefits(benefits);
      setRecognitionData(recognition);
    }
    if (user.role === "superAdmin") {
      const [requestReports, users, reports, adminSummary, recognitionQueue, anniversaryData] = await Promise.all([
        api("/requests/reported"),
        api("/admin/users?page=1"),
        api("/admin/reports"),
        api("/admin/stats"),
        api("/recognition/admin/review"),
        api("/recognition/admin/anniversaries"),
      ]);
      setReportedRequests(requestReports.requests);
      setAdminUsers(users.users);
      setAdminUsersPage(users.page);
      setAdminUsersHasMore(users.hasMore);
      setAccountReports(reports.reports);
      setAdminStats(adminSummary);
      setRecognitionReview(recognitionQueue);
      setAnniversaryAdminData(anniversaryData);
    }
  }, [user]);

  const refresh = useCallback(async () => {
    setError("");
    try { await Promise.all([loadPublic(), loadDonors()]); }
    catch (err) { setError(err.message); }
  }, [loadDonors, loadPublic]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!localStorage.getItem("lifelink-token")) return;
    api("/auth/me")
      .then(({ user: sessionUser }) => setUser(sessionUser))
      .catch((err) => {
        setToken("");
        setError(err.message);
      });
  }, []);
  useEffect(() => {
    if (!user) {
      setProfile(null);
      setNotifications([]);
      setInventory([]);
      setBloodTransfers({ incoming: [], outgoing: [] });
      setDonorBenefits(null);
      setRecognitionData(null);
      setRecognitionReview(null);
      setAnniversaryAdminData(null);
      setPendingDonations([]);
      setAdminUsers([]);
      setAdminUsersPage(1);
      setAdminUsersHasMore(false);
      setAccountReports([]);
      setAdminStats(null);
      return;
    }
    loadPrivate().catch((err) => setError(err.message));
  }, [user, loadPrivate]);
  useEffect(() => {
    api("/donors/map").then((data) => setMapDonors(data.donors)).catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    if (!emergencyRequestId) return;
    setEmergencyLoading(true);
    api(`/requests/${encodeURIComponent(emergencyRequestId)}/emergency`)
      .then(({ request }) => setEmergencyRequest(request))
      .catch((err) => setEmergencyError(err.message))
      .finally(() => setEmergencyLoading(false));
  }, [emergencyRequestId]);

  const activeRequests = useMemo(() => requests.filter((request) => isCurrentRequest(request, currentTime)), [currentTime, requests]);
  const visibleRequests = useMemo(() => {
    const filtered = activeRequests.filter((request) =>
      (requestFilters.bloodGroup === "Any" || request.bloodGroup === requestFilters.bloodGroup) &&
      (!requestFilters.city || request.city.toLowerCase().includes(requestFilters.city.trim().toLowerCase())) &&
      (!requestFilters.hospital || request.hospital.toLowerCase().includes(requestFilters.hospital.trim().toLowerCase())) &&
      (requestFilters.urgency === "Any" || request.urgency === requestFilters.urgency)
    );
    return sortRequestsSoon
      ? filtered.sort((a, b) => new Date(a.neededBy) - new Date(b.neededBy))
      : filtered;
  }, [activeRequests, requestFilters, sortRequestsSoon]);
  const visibleStock = useMemo(() => publicInventory.filter((entry) =>
    (stockFilters.bloodGroup === "Any" || entry.bloodGroup === stockFilters.bloodGroup) &&
    (!stockFilters.city || (entry.city || "").toLowerCase().includes(stockFilters.city.trim().toLowerCase())) &&
    (!stockFilters.hospital || (entry.hospitalName || "").toLowerCase().includes(stockFilters.hospital.trim().toLowerCase())) &&
    (!stockQuery.trim() || [entry.bloodGroup, entry.hospitalName, entry.city, entry.area]
      .some((value) => (value || "").toLowerCase().includes(stockQuery.trim().toLowerCase())))
  ), [publicInventory, stockFilters, stockQuery]);
  const donorAlternatives = useMemo(() => publicInventory
    .filter((entry) =>
      entry.units > 0 &&
      (!filters.city || entry.city.toLowerCase().includes(filters.city.trim().toLowerCase())) &&
      (filters.bloodGroup === "Any" || entry.bloodGroup === filters.bloodGroup)
    )
    .sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt))
    .slice(0, 3), [publicInventory, filters]);
  const countPending = stats.requests?.Pending || 0;
  const unreadCount = notifications.filter((item) => !item.readAt).length;

  function setField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
  }
  function setRequestField(event) {
    const { name, value } = event.target;
    setRequestForm((current) => ({ ...current, [name]: value }));
  }

  function openAuth(mode = "login") {
    setAuthMode(mode);
    setError("");
    setForm({ ...blankDonor, role: authRole });
    setModal("auth");
  }

  async function submitAuth(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      let payload;
      if (authMode === "login") {
        payload = await api("/auth/login", { method: "POST", body: { email: form.email, password: form.password } });
      } else {
        payload = await api("/auth/register", {
          method: "POST",
          body: {
            ...form,
            role: authRole,
            phone: authRole === "patient" ? undefined : form.phone,
            age: authRole === "donor" ? Number(form.age) : undefined,
            organizationType: authRole === "hospital" ? form.organizationType : undefined,
            publicContactPhone: authRole === "hospital" ? form.publicContactPhone : false,
            lastDonationAt: form.lastDonationAt ? new Date(`${form.lastDonationAt}T00:00:00`).toISOString() : "",
            latitude: form.latitude === "" ? undefined : Number(form.latitude),
            longitude: form.longitude === "" ? undefined : Number(form.longitude),
          },
        });
      }
      setToken(payload.token);
      setUser(payload.user);
      setModal("");
      setNotice(authMode === "register"
        ? payload.user.isVerified
          ? "Welcome to LifeLine. Your account is ready."
          : "Your account has been created and is waiting for platform verification."
        : "Welcome back.");
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  async function submitRequest(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const payload = await api("/requests", {
        method: "POST",
        body: {
          ...requestForm,
          neededBy: new Date(requestForm.neededBy).toISOString(),
          units: Number(requestForm.units),
          latitude: requestForm.latitude === "" ? undefined : Number(requestForm.latitude),
          longitude: requestForm.longitude === "" ? undefined : Number(requestForm.longitude),
        },
      });
      setRequests((current) => [payload.request, ...current]);
      setModal("");
      setRequestForm(blankRequest);
      setNotice(`Request posted. ${payload.matchingDonorsNotified} matching donor${payload.matchingDonorsNotified === 1 ? "" : "s"} notified${payload.broadcastRadiusKm ? ` within ${payload.broadcastRadiusKm} km or in the same area` : " in the same area"}.`);
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  function useCurrentRequestLocation() {
    if (!navigator.geolocation) {
      setError("Location access isn't available in this browser. You can still post using your city and area.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setRequestForm((current) => ({ ...current, latitude: String(coords.latitude), longitude: String(coords.longitude) }));
        setError("");
      },
      () => setError("Couldn't access your location. Check browser permission or continue with city and area matching."),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  }

  async function updateDonorAvailability(isAvailable) {
    try {
      const response = await api("/donors/me/availability", { method: "PATCH", body: { isAvailable } });
      setProfile((current) => current ? { ...current, isAvailable: response.isAvailable } : current);
      setNotice(response.isAvailable ? "You're marked available to help." : "You're marked unavailable. You won't receive new donor matches.");
      await Promise.all([
        loadDonors(),
        api("/donors/map").then((data) => setMapDonors(data.donors)),
      ]);
    } catch (err) { setError(err.message); }
  }

  async function confirmDonation(donation) {
    try {
      await api(`/donations/${donation.id}/verify`, { method: "PATCH", body: {} });
      setPendingDonations((current) => current.filter((item) => item.id !== donation.id));
      setNotice(`Donation verified for ${donation.donorName}. Their certificate and donor benefits are now available.`);
    } catch (err) { setError(err.message); }
  }

  async function redeemCheckup(code) {
    const response = await api("/donations/checkups/redeem", { method: "POST", body: { code } });
    setNotice(`Checkup voucher ${response.checkupNumber} redeemed for ${response.donorName}.`);
    return response;
  }

  async function saveAnniversaryPreferences(preferences) {
    try {
      const response = await api("/recognition/me/preferences", { method: "PATCH", body: preferences });
      setRecognitionData((current) => current ? { ...current, preferences: response.preferences } : current);
      setNotice("Anniversary notification preferences saved.");
    } catch (err) { setError(err.message); }
  }

  async function saveFacilityContactPreference(publicContactPhone) {
    try {
      const response = await api("/auth/me", { method: "PATCH", body: { publicContactPhone } });
      setProfile((current) => current ? { ...current, ...response.user } : current);
      setUser((current) => current ? { ...current, ...response.user } : current);
      await loadPublic();
      setNotice(publicContactPhone
        ? "Your facility phone will appear on verified public stock listings."
        : "Your facility phone is hidden from public stock listings.");
    } catch (err) { setError(err.message); }
  }

  async function saveGalleryConsent(publicConsent) {
    try {
      const response = await api("/recognition/me/public-consent", { method: "PATCH", body: { publicConsent } });
      setRecognitionData((current) => current ? { ...current, publicConsent: response.publicConsent, photoStatus: response.photoStatus } : current);
      await loadPublic();
      setNotice(publicConsent ? "Public recognition consent saved. Your photo must be approved before appearing." : "Your public profile is now hidden.");
    } catch (err) { setError(err.message); }
  }

  async function uploadGalleryPhoto(file) {
    try {
      if (!file) return;
      const photo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Couldn't read that image file."));
        reader.readAsDataURL(file);
      });
      await api("/recognition/me/photo", { method: "PUT", body: { photo, publicConsent: true } });
      await loadPrivate();
      await loadPublic();
      setNotice("Photo submitted for admin approval.");
    } catch (err) { setError(err.message); }
  }

  async function removeGalleryPhoto() {
    try {
      await api("/recognition/me/photo", { method: "DELETE" });
      await loadPrivate();
      await loadPublic();
      setNotice("Your photo has been removed and your public profile hidden.");
    } catch (err) { setError(err.message); }
  }

  async function refreshRecognitionAdmin() {
    const [review, anniversaries] = await Promise.all([
      api("/recognition/admin/review"),
      api("/recognition/admin/anniversaries"),
    ]);
    setRecognitionReview(review);
    setAnniversaryAdminData(anniversaries);
  }

  async function reviewRecognition(kind, item, action, prize) {
    try {
      await api(`/recognition/admin/review/${kind}/${item.id}`, {
        method: "PATCH",
        body: { action, reviewNote: "", ...(prize ? { prize } : {}) },
      });
      await Promise.all([refreshRecognitionAdmin(), loadPublic()]);
      setNotice(`${kind[0].toUpperCase()}${kind.slice(1)} ${action === "reject" ? "rejected" : action === "issue" ? "issued" : "approved"}.`);
    } catch (err) { setError(err.message); }
  }

  async function addDonorPrize(values) {
    try {
      await api("/recognition/admin/rewards", {
        method: "POST",
        body: { donorId: values.donorId, milestone: Number(values.milestone), prize: values.prize },
      });
      await refreshRecognitionAdmin();
      setNotice("Sponsored prize added to the donor review queue.");
    } catch (err) { setError(err.message); }
  }

  async function updateStatus(request, status) {
    if (status === "Cancelled" && !window.confirm("Cancel this blood request? Donors will no longer be able to respond.")) return;
    try {
      await api(`/requests/${request.id}/status`, { method: "PATCH", body: { status } });
      await loadPublic();
      if (user) await loadPrivate();
      setNotice(status === "Cancelled" ? "Your blood request has been cancelled." : `Request marked ${status.toLowerCase()}.`);
    } catch (err) { setError(err.message); }
  }

  async function reportRequest(request) {
    const reason = window.prompt("Why are you reporting this request? (5–300 characters)");
    if (!reason) return;
    try {
      const response = await api(`/requests/${request.id}/report`, { method: "POST", body: { reason } });
      setNotice(response.message);
    } catch (err) { setError(err.message); }
  }

  async function markRead(notification) {
    if (notification.readAt) return;
    try {
      await api(`/requests/notifications/${notification.id}/read`, { method: "PATCH" });
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item));
    } catch (err) { setError(err.message); }
  }

  async function reviewRequest(request, action) {
    try {
      await api(`/requests/${request.id}/review`, { method: "PATCH", body: { action } });
      setReportedRequests((current) => current.filter((item) => item.id !== request.id));
      if (action === "remove") setRequests((current) => current.filter((item) => item.id !== request.id));
      setNotice(action === "verify" ? "Request verified and restored to the board." : "Request removed from the public board.");
    } catch (err) { setError(err.message); }
  }

  async function respondToRequest(request) {
    if (!user) return openAuth("login");
    if (user.role !== "donor") {
      setError("Sign in with a donor account to offer help.");
      return;
    }
    try {
      const response = await api(`/requests/${request.id}/respond`, { method: "POST", body: {} });
      setNotice(response.message);
    } catch (err) { setError(err.message); }
  }

  async function reportAccount(donor) {
    if (!user) return openAuth("login");
    const reason = window.prompt(`Why are you reporting ${donor.name}'s account? (5–300 characters)`);
    if (!reason) return;
    try {
      const response = await api("/account-reports", { method: "POST", body: { targetId: donor.id, reason } });
      setNotice(response.message);
    } catch (err) { setError(err.message); }
  }

  async function respondAsHospital(request, responseDetails) {
    try {
      const response = await api(`/requests/${request.id}/hospital-response`, { method: "POST", body: responseDetails });
      setNotice(response.message);
    } catch (err) { throw err; }
  }

  async function saveInventory(values) {
    const response = await api("/inventory", { method: "POST", body: values });
    setInventory((current) => [
      ...current.filter((item) => item.id !== response.inventory.id),
      response.inventory,
    ].sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt)));
  }

  async function deleteInventory(entry) {
    try {
      await api(`/inventory/${entry.id}`, { method: "DELETE" });
      setInventory((current) => current.filter((item) => item.id !== entry.id));
      setNotice("Inventory batch removed.");
    } catch (err) { setError(err.message); }
  }

  async function requestBloodTransfer(entry) {
    if (!user || user.role !== "hospital") {
      openAuth("login");
      return;
    }
    if (!user.isVerified) {
      setError("Your facility must be verified before requesting blood transfers.");
      return;
    }
    const unitsText = window.prompt(`How many units of ${entry.bloodGroup} do you need from ${entry.hospitalName}?`, "1");
    if (unitsText === null) return;
    const units = Number(unitsText);
    if (!Number.isInteger(units) || units < 1 || units > entry.units) {
      setError(`Enter a whole number between 1 and ${entry.units}.`);
      return;
    }
    const note = window.prompt("Optional coordination note (maximum 300 characters)", "") || "";
    try {
      const response = await api(`/inventory/${entry.id}/transfer`, { method: "POST", body: { units, note } });
      await loadPrivate();
      setNotice(response.message);
    } catch (err) { setError(err.message); }
  }

  async function updateBloodTransfer(transfer, status) {
    try {
      const response = await api(`/inventory/transfers/${transfer.id}/status`, { method: "PATCH", body: { status } });
      await loadPrivate();
      await loadPublic();
      setNotice(response.message);
    } catch (err) { setError(err.message); }
  }

  async function updateManagedAccount(account, action) {
    try {
      const response = await api(`/admin/users/${account.id}`, { method: "PATCH", body: { action } });
      setAdminUsers((current) => current.map((item) => item.id === account.id ? { ...item, ...response.user } : item));
      if (action === "verify" && account.role === "donor") {
        await Promise.all([loadDonors(), api("/donors/map").then((data) => setMapDonors(data.donors))]);
      }
      const actionNotices = {
        verify: "Account verified.",
        suspend: "Account suspended.",
        activate: "Account reactivated.",
        enableCheckups: "Facility added as a checkup partner.",
        disableCheckups: "Facility removed from checkup partners.",
      };
      setNotice(actionNotices[action]);
      const summary = await api("/admin/stats");
      setAdminStats(summary);
      return true;
    } catch (err) { setError(err.message); }
    return false;
  }

  async function updateManagedDonor(donor, values) {
    const response = await api(`/admin/donors/${donor.id}`, { method: "PATCH", body: values });
    setNotice(`Donor profile updated for ${response.donor.name}.`);
    try {
      await Promise.all([
        loadDonors(),
        api("/donors/map").then((data) => setMapDonors(data.donors)),
      ]);
    } catch (err) {
      setError(`Donor details were saved, but public donor listings could not be refreshed: ${err.message}`);
    }
    return response.donor;
  }

  async function loadMoreAdminUsers() {
    try {
      const nextPage = adminUsersPage + 1;
      const pageData = await api(`/admin/users?page=${nextPage}`);
      setAdminUsers((current) => [...current, ...pageData.users]);
      setAdminUsersPage(pageData.page);
      setAdminUsersHasMore(pageData.hasMore);
    } catch (err) { setError(err.message); }
  }

  async function updateAccountReport(report, action) {
    try {
      await api(`/admin/reports/${report.id}`, { method: "PATCH", body: { action } });
      setAccountReports((current) => current.filter((item) => item.id !== report.id));
      if (action === "suspend") {
        setAdminUsers((current) => current.map((item) => item.id === report.target.id ? { ...item, isActive: false } : item));
      }
      setNotice(action === "suspend" ? "Account suspended and report resolved." : `Account report ${action}d.`);
      setAdminStats(await api("/admin/stats"));
    } catch (err) { setError(err.message); }
  }

  function signOut() {
    setToken("");
    setUser(null);
    setRecognitionData(null);
    setView("home");
    setNotice("You have been signed out.");
  }

  function beginRequest() {
    setError("");
    if (!user) return openAuth("login");
    if (!["patient", "hospital", "superAdmin"].includes(user.role)) {
      setError("Sign in with a patient or verified hospital account to post a blood request.");
      return;
    }
    if (user.role === "hospital" && !user.isVerified) {
      setError("Your facility must be verified before posting emergency requests.");
      return;
    }
    setRequestForm({
      ...blankRequest,
      hospital: user.role === "hospital" ? user.name : "",
      city: user.role === "hospital" ? user.city || "" : "",
      area: user.role === "hospital" ? user.area || "" : "",
    });
    setModal("request");
  }

  function requestForDonor(donor) {
    setError("");
    if (!user) return openAuth("login");
    if (!["patient", "hospital", "superAdmin"].includes(user.role)) {
      setError("Sign in with a patient or verified hospital account to post a blood request.");
      return;
    }
    if (user.role === "hospital" && !user.isVerified) {
      setError("Your facility must be verified before posting emergency requests.");
      return;
    }
    setRequestForm({
      ...blankRequest,
      bloodGroup: donor.bloodGroup,
      city: donor.city,
      area: donor.area,
    });
    setModal("request");
  }

  function manageDonorProfile() {
    if (user?.role === "donor") setModal("profile");
    else if (user) setError("Sign in with a donor account to manage donor details.");
    else openAuth("register");
  }

  function sectionLink(target) {
    setView(target);
    setMobileMenu(false);
    if (target === "home") window.scrollTo({ top: 0, behavior: "smooth" });
    else document.getElementById(target)?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div className="app-shell">
      <div className="topline"><span><HeartHandshake size={14} /> A community that shows up</span><span>Emergency? Always contact your local blood bank first.</span></div>
      <header className="site-header">
        <a href="#home" className="brand" onClick={(event) => { event.preventDefault(); sectionLink("home"); }}>
          <span className="brand-mark"><Droplet size={23} fill="currentColor" /></span>
          <span className="brand-copy"><b>LifeLine</b><small>Every second matters.</small></span>
        </a>
        <button className="mobile-menu" aria-label="Toggle navigation" onClick={() => setMobileMenu(!mobileMenu)}><Menu size={21} /></button>
        <nav className={mobileMenu ? "nav-links nav-open" : "nav-links"}>
          <button className={view === "home" ? "nav-active" : ""} onClick={() => sectionLink("home")}>Home</button>
          <button onClick={() => sectionLink("features")}>How it works</button>
          <button onClick={() => sectionLink("requests")}>Blood requests <span className="nav-count">{countPending}</span></button>
          <button onClick={() => sectionLink("donors")}>Find donors</button>
          <button onClick={() => sectionLink("inventory")}>Blood stock</button>
          <button onClick={() => sectionLink("heroes")}>Our heroes</button>
          <button onClick={() => sectionLink("map")}>Live map</button>
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              {user.role === "donor" && <button className="icon-button notification-button" aria-label={`${unreadCount} unread notifications`} onClick={() => sectionLink("dashboard")}><Bell size={18} />{unreadCount > 0 && <i>{unreadCount}</i>}</button>}
              <button className="user-chip" onClick={() => sectionLink("dashboard")}><span className="avatar">{user.name[0]}</span><span>{user.name.split(" ")[0]}</span><ChevronDown size={14} /></button>
              <button className="icon-button logout-button" aria-label="Sign out" onClick={signOut}><LogOut size={17} /></button>
            </>
          ) : <><button className="button-text" onClick={() => openAuth("login")}>Sign in</button><button className="button button-small" onClick={() => openAuth("register")}>Join as a donor <ArrowRight size={15} /></button></>}
        </div>
      </header>

      {error && <div className="alert alert-error global-alert"><CircleHelp size={17} />{error}<button onClick={() => setError("")} aria-label="Dismiss"><X size={16} /></button></div>}
      {notice && <div className="alert alert-success global-alert"><Check size={17} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={16} /></button></div>}

      {emergencyRequestId ? (
        emergencyLoading
          ? <EmergencyPublicPage loading />
          : emergencyRequest
            ? <EmergencyPublicPage request={emergencyRequest} />
            : <EmergencyPublicPage error={emergencyError} />
      ) : view === "dashboard" && user ? (
        <Dashboard
          user={user} profile={profile} notifications={notifications} requests={requests}
          onProfile={() => setModal("profile")} onMarkRead={markRead}
          onAvailability={updateDonorAvailability} onQrRequest={setQrRequest}
          donorBenefits={donorBenefits} pendingDonations={pendingDonations}
          recognitionData={recognitionData} onSavePreferences={saveAnniversaryPreferences}
          onSaveGalleryConsent={saveGalleryConsent} onUploadGalleryPhoto={uploadGalleryPhoto}
          onRemoveGalleryPhoto={removeGalleryPhoto}
          onConfirmDonation={confirmDonation} onRedeemCheckup={redeemCheckup}
          onSaveFacilityContact={saveFacilityContactPreference}
          onRequestStatus={updateStatus} onNewRequest={beginRequest} onSignOut={signOut}
          reports={reportedRequests} onReview={reviewRequest} inventory={inventory}
          onSaveInventory={saveInventory} onDeleteInventory={deleteInventory}
          onHospitalRespond={respondAsHospital} adminUsers={adminUsers}
          onManagedAccount={updateManagedAccount} accountReports={accountReports}
          onAccountReport={updateAccountReport} adminStats={adminStats}
          onLoadMoreAccounts={loadMoreAdminUsers} adminUsersHasMore={adminUsersHasMore}
          onSaveManagedDonor={updateManagedDonor}
          recognitionReview={recognitionReview} anniversaryAdminData={anniversaryAdminData}
                  onReviewRecognition={reviewRecognition} onAddDonorPrize={addDonorPrize}
                  bloodTransfers={bloodTransfers} onUpdateBloodTransfer={updateBloodTransfer}
        />
      ) : (
        <>
          <main>
            <section id="home" className="hero-section">
              <div className="hero-copy">
                <div className="eyebrow"><span className="eyebrow-dot" /> YOUR COMMUNITY. ONE LIFELINE.</div>
                <h1>Be the reason<br />someone gets <em>another</em><br /><span>tomorrow.</span></h1>
                <p className="hero-intro">When every second matters, the right connection can change everything. Find a donor nearby or step up for someone who needs you.</p>
                <div className="hero-buttons">
                  <button className="button button-primary" onClick={() => sectionLink("donors")}><Search size={17} /> Find a donor <ArrowRight size={16} /></button>
                  <button className="button button-outline" onClick={beginRequest}><Plus size={18} /> Post a request</button>
                </div>
                <button className="feature-explainer-link" onClick={() => sectionLink("features")}>Explore all LifeLine features <ArrowDown size={14} /></button>
                <div className="hero-proof"><div className="avatar-stack"><span>A</span><span>M</span><span>R</span><span><Heart size={13} fill="currentColor" /></span></div><p><strong>{stats.donors.toLocaleString()}+</strong> donors in the community<br /><small>Real people. Ready to help.</small></p></div>
              </div>
              <div className="hero-visual">
                <div className="hero-art">
                  <div className="art-glow" />
                  <div className="art-circle art-circle-one" /><div className="art-circle art-circle-two" />
                  <div className="art-heart"><Heart size={118} strokeWidth={1.1} fill="#df5961" /></div>
                  <div className="art-drop art-drop-one"><Droplet size={27} fill="currentColor" /></div>
                  <div className="art-drop art-drop-two"><Droplet size={17} fill="currentColor" /></div>
                  <div className="art-caption"><span className="pulse-dot" /> A little of you. A lot of life.</div>
                  <div className="floating-card card-donor"><span className="mini-icon mint"><HeartHandshake size={18} /></span><span><b>One donation</b><small>can help save up to 3 lives</small></span><Check className="card-check" size={17} /></div>
                  <div className="floating-card card-request"><span className="mini-icon rose"><Droplet size={17} fill="currentColor" /></span><span><b>Someone needs you</b><small>2 km away · O− needed</small></span></div>
                </div>
              </div>
              <div className="hero-scroll"><span>Scroll to explore</span><ArrowDown size={14} /></div>
            </section>

            <section className="impact-strip">
              <div><span className="impact-icon"><Users size={20} /></span><span><b>{stats.donors.toLocaleString()}+</b><small>Community donors</small></span></div>
              <i />
              <div><span className="impact-icon impact-icon-red"><Droplet size={20} fill="currentColor" /></span><span><b>{stats.livesImpacted.toLocaleString()}</b><small>Requests fulfilled</small></span></div>
              <i />
              <div><span className="impact-icon"><Hospital size={20} /></span><span><b>{countPending.toLocaleString()}</b><small>People need help now</small></span></div>
              <button onClick={() => sectionLink("requests")}>See how you can help <ArrowRight size={15} /></button>
            </section>

            <section id="features" className="content-section feature-guide">
              <div className="section-heading">
                <div><div className="eyebrow">ONE PLATFORM. FOUR ROLES.</div><h2>How LifeLine<br /><em>brings help together.</em></h2></div>
                <div className="heading-side"><p>LifeLine helps patients, donors, hospitals, and moderators coordinate blood requests. Here’s what each person can do and how the safety checks work.</p></div>
              </div>
              <div className="role-guide-grid">
                <article className="role-guide-card"><span className="role-guide-icon role-patient"><HeartHandshake size={20} /></span><div className="eyebrow">FOR PATIENTS</div><h3>Request help nearby</h3><p>Create an emergency request with blood group, hospital, city, units, urgency, and time needed. Track responses, hear from facilities, update status, or cancel your request.</p><button onClick={beginRequest}>Post a request <ArrowRight size={14} /></button></article>
                <article className="role-guide-card"><span className="role-guide-icon role-donor"><Droplet size={20} /></span><div className="eyebrow">FOR DONORS</div><h3>Choose when to help</h3><p>Set your blood group, city, donation date, availability, and optional map consent. Browse compatible requests, offer help, and control availability from your dashboard.</p><button onClick={manageDonorProfile}>{user?.role === "donor" ? "Update my profile" : "Join as a donor"} <ArrowRight size={14} /></button></article>
                <article className="role-guide-card"><span className="role-guide-icon role-hospital"><Hospital size={20} /></span><div className="eyebrow">FOR HOSPITALS & BLOOD BANKS</div><h3>Share verified local support</h3><p>After platform verification, manage stock by blood group and expiry date, view local requests, report available units, and confirm completed donations at your facility.</p><small>Checkup partners can also redeem a donor’s one-use yearly vouchers.</small></article>
                <article className="role-guide-card"><span className="role-guide-icon role-admin"><ShieldCheck size={20} /></span><div className="eyebrow">FOR SUPER ADMINS</div><h3>Keep the network trusted</h3><p>Search and manage donor profiles, review private donor details, verify donors and facilities, review reports, suspend or reactivate accounts, monitor emergency requests, and designate checkup partners.</p></article>
              </div>
              <div className="feature-guide-heading"><div className="eyebrow">TOOLS THAT CONNECT THE COMMUNITY</div><h3>All options are enabled.</h3></div>
              <div className="platform-feature-grid">
                <FeatureGuideCard icon={Search} title="Compatible donor search" text="Search by blood group, city, and area. Results include active, verified donors who pass the preliminary 90-day donation interval check. Medical staff make the final eligibility decision." />
                <FeatureGuideCard icon={Droplet} title="Rare blood group finder" text="Open a dedicated search for AB−, B−, and O− donors, with city and area filters to help locate these less common blood groups." />
                <FeatureGuideCard icon={Bell} title="Emergency donor alerts" text="Matching donors can receive in-app notifications and, when email is configured, email alerts. With optional location permission, a request can also reach compatible donors within 25 km." />
                <FeatureGuideCard icon={Hospital} title="Blood-bank stock & alternatives" text="Browse current stock reported by verified facilities. If no donor match appears, LifeLine can suggest matching nearby facility stock. Always contact the facility to confirm." />
                <FeatureGuideCard icon={MapPin} title="Privacy-aware community map" text="Explore active requests and approximate locations only from donors who explicitly consented to appear on the map. Exact donor coordinates are not public." />
                <FeatureGuideCard icon={QrCode} title="Emergency request QR" text="Verified active requests can show a QR link with blood group, urgency, and hospital coordination details. Patient contact and private medical details are not included." />
                <FeatureGuideCard icon={Award} title="Donation certificates & rewards" text="After the named verified facility confirms a completed donation, donors receive a downloadable certificate, 100 points per donation, and digital milestone awards." />
                <FeatureGuideCard icon={Heart} title="Three annual checkups" text="A verified donation unlocks up to three one-use checkup vouchers per calendar year. Only designated partner facilities can redeem them; confirm the free service before visiting." />
                <FeatureGuideCard icon={ShieldCheck} title="Reports, privacy & safety" text="Report suspicious accounts or requests for admin review. Donor contact details stay private until a donor responds to a request; coordinate all care with licensed blood-bank staff." />
              </div>
              <p className="feature-guide-note"><CircleHelp size={15} /> LifeLine is a community connection platform, not an emergency service or medical provider. In urgent situations, contact your hospital or local blood bank directly.</p>
            </section>

            <section id="donor-rewards" className="content-section donor-rewards-section">
              <div className="section-heading">
                <div><div className="eyebrow">THANK YOU FOR SHOWING UP</div><h2>Your courage.<br /><em>Recognized and rewarded.</em></h2></div>
                <div className="heading-side"><p>Verified blood donations unlock certificates, LifeLine points, milestone prizes, and free health checkups through participating partners.</p></div>
              </div>
              <div className="donor-reward-benefits">
                <article><span className="reward-benefit-icon"><Award size={22} /></span><div className="eyebrow">CERTIFICATE</div><h3>Proof of your life-saving act</h3><p>Download a personal certificate after a verified facility confirms your donation.</p></article>
                <article><span className="reward-benefit-icon"><Heart size={22} /></span><div className="eyebrow">MILESTONE PRIZES</div><h3>Earn 100 points per donation</h3><p>Unlock badges and recognition at 1, 3, 5, and 10 verified donations. Physical prizes depend on participating sponsors and facilities.</p></article>
                <article><span className="reward-benefit-icon"><ShieldCheck size={22} /></span><div className="eyebrow">FREE HEALTH CHECKUPS</div><h3>Up to 3 checkups every year</h3><p>One verified donation in a calendar year unlocks three one-time voucher codes for LifeLine partner facilities.</p></article>
              </div>
              <button className="button button-primary reward-section-button" onClick={manageDonorProfile}>Join as a donor <ArrowRight size={15} /></button>
            </section>

            <section id="heroes" className="content-section heroes-section">
              <div className="section-heading">
                <div><div className="eyebrow">OUR REAL-LIFE HEROES</div><h2>Every donation<br /><em>deserves recognition.</em></h2></div>
                <div className="heading-side"><p>Meet donors who chose to share their story. Profiles appear only with explicit consent and after LifeLine admin approval.</p></div>
              </div>
              {heroes.length ? <div className="hero-gallery-grid">{heroes.map((hero) => <article className="hero-gallery-card" key={hero.id}>
                <img src={`${(import.meta.env.VITE_API_URL || "").replace(/\/$/, "")}${hero.photoUrl}`} alt={`${hero.name}, ${hero.bloodGroup} blood donor`} loading="lazy" />
                <div className="hero-gallery-details"><div className="hero-gallery-title"><h3>{hero.name}</h3><span>{hero.bloodGroup}</span></div><p>{hero.donationCount} verified donation{hero.donationCount === 1 ? "" : "s"}</p>
                  {hero.achievements.length > 0 && <div className="hero-gallery-badges">{hero.achievements.map((achievement) => <span key={achievement._id}><Award size={13} />{achievement.title}</span>)}</div>}
                  {hero.rewards.length > 0 && <small className="hero-gallery-prize">{hero.rewards.map((reward) => reward.prize).join(" · ")}</small>}
                  {hero.donations.length > 0 && <small className="hero-gallery-dates">Verified donation dates: {hero.donations.map((date) => dateLabel(date, { month: "short", day: "numeric", year: "numeric" })).join(", ")}</small>}
                </div>
              </article>)}</div> : <EmptyState compact icon={<Heart />} title="Our heroes are being recognized" text="Approved donor profiles will appear here when donors choose to share their photos and stories." />}
            </section>

            <section id="requests" className="content-section requests-section">
              <div className="section-heading">
                <div><div className="eyebrow">HELP NEEDED NEAR YOU</div><h2>Every request is<br /><em>someone's</em> someone.</h2></div>
                <div className="heading-side"><p>A neighbor, a parent, a friend. Browse open requests and be the connection that brings hope closer.</p><button className="button button-outline button-compact" onClick={beginRequest}>Post a request <ArrowRight size={15} /></button></div>
              </div>
              <div className="requests-toolbar">
                <div className="live-label"><span className="live-dot" /> LIVE COMMUNITY BOARD</div>
                <div className="board-filters"><button className={!sortRequestsSoon ? "filter-active" : ""} onClick={() => setSortRequestsSoon(false)}>All requests</button><button className={sortRequestsSoon ? "filter-active" : ""} onClick={() => setSortRequestsSoon(true)}>Needed soon</button></div>
              </div>
              <div className="request-search">
                <label><span>Blood group</span><select value={requestFilters.bloodGroup} onChange={(event) => setRequestFilters((current) => ({ ...current, bloodGroup: event.target.value }))}>{groups.map((group) => <option key={group}>{group}</option>)}</select></label>
                <label><span>City</span><input value={requestFilters.city} onChange={(event) => setRequestFilters((current) => ({ ...current, city: event.target.value }))} placeholder="Any city" /></label>
                <label><span>Hospital or blood bank</span><input value={requestFilters.hospital} onChange={(event) => setRequestFilters((current) => ({ ...current, hospital: event.target.value }))} placeholder="Search hospitals" /></label>
                <label><span>Urgency</span><select value={requestFilters.urgency} onChange={(event) => setRequestFilters((current) => ({ ...current, urgency: event.target.value }))}><option>Any</option><option>Critical</option><option>Urgent</option><option>Routine</option></select></label>
                <button className="button-text" onClick={() => setRequestFilters(blankRequestFilters)}>Clear filters</button>
              </div>
              {visibleRequests.length ? (
                <div className="request-grid">{visibleRequests.slice(0, 6).map((request) => <RequestCard key={request.id} request={request} user={user} onStatus={updateStatus} onReport={reportRequest} onHelp={respondToRequest} onQr={() => setQrRequest(request)} />)}</div>
              ) : <EmptyState icon={<HeartHandshake />} title={activeRequests.length ? "No requests match those filters" : "No open requests right now"} text={activeRequests.length ? "Try a different blood group, city, hospital, or urgency." : "That's good news. Check back soon or be ready to help when the next call comes in."} />}
              <div className="urgent-note"><ShieldCheck size={17} /><span><b>See a request that doesn't look right?</b> Report it for review. We verify reports to keep this community safe.</span></div>
            </section>

            <section id="donors" className="content-section donor-section">
              <div className="section-heading donor-heading">
                <div><div className="eyebrow">FIND A LIFELINE</div><h2>Good people.<br /><em>Right around</em> you.</h2></div>
                <div className="heading-side"><p>Search our community of willing donors. We only show donors who are available and preliminarily eligible.</p><span className="privacy-caption"><ShieldCheck size={15} /> Donor contact details are never public</span></div>
              </div>
              <div className="search-panel">
                <label><span>{rareMode ? "Rare donor blood group" : "Needed blood group"}</span><select value={filters.bloodGroup} onChange={(e) => setFilters({ ...filters, bloodGroup: e.target.value })}>{(rareMode ? ["Any", ...rareGroups] : groups).map((group) => <option key={group}>{group}</option>)}</select></label>
                <label><span>City</span><input value={filters.city} onChange={(e) => setFilters({ ...filters, city: e.target.value })} placeholder="e.g. Pune" /></label>
                <label><span>Area or neighborhood</span><input value={filters.area} onChange={(e) => setFilters({ ...filters, area: e.target.value })} placeholder="e.g. Baner" /></label>
                <button className="button button-primary search-submit" onClick={() => loadDonors().catch((err) => setError(err.message))}><Search size={17} /> {includeCompatible ? "Find compatible donors" : "Find exact matches"}</button>
              </div>
              <label className="compatibility-search-toggle">
                <input type="checkbox" checked={includeCompatible} onChange={(event) => {
                  const nextValue = event.target.checked;
                  setIncludeCompatible(nextValue);
                }} />
                <span><b>Include compatible blood groups</b><small>{includeCompatible ? "Enabled — shows all red-cell compatible donor groups." : "Disabled — exact blood-group matches only."}</small></span>
              </label>
              <div className={`rare-network ${rareMode ? "rare-network-active" : ""}`}>
                <span><b>Rare blood group network</b><small>Dedicated search for AB−, B−, and O− donors</small></span>
                <button className="button button-outline button-compact" aria-pressed={rareMode} onClick={() => {
                  const nextRareMode = !rareMode;
                  const nextFilters = nextRareMode ? { ...filters, bloodGroup: "Any" } : filters;
                  setRareMode(nextRareMode);
                  setFilters(nextFilters);
                  loadDonors(nextRareMode, nextFilters).catch((err) => setError(err.message));
                }}>{rareMode ? "Show all donors" : "Open rare donor finder"} <ArrowRight size={14} /></button>
              </div>
              <div className="donor-result-head"><span>{donors.length} available {donors.length === 1 ? "donor" : "donors"}</span><small><ShieldCheck size={14} /> Only donors who are currently available and pass the preliminary 90-day check</small></div>
              {donors.length ? <div className="donor-grid">{donors.slice(0, 6).map((donor, index) => <DonorCard key={donor.id} donor={donor} index={index} onReport={reportAccount} onRequest={requestForDonor} canRequest={!user || ["patient", "superAdmin"].includes(user.role)} currentUserId={user?.id} />)}</div> : <><EmptyState compact icon={<Search />} title={rareMode ? "No rare-group donors in this area yet" : "No matching donors yet"} text="Try widening your search or checking a nearby city." />{donorAlternatives.length > 0 && <AlternativeFacilities entries={donorAlternatives} onViewStock={() => {
                setStockFilters({ bloodGroup: filters.bloodGroup, city: filters.city, hospital: "" });
                sectionLink("inventory");
              }} />}</>}
              <p className="medical-disclaimer"><CircleHelp size={15} /> LifeLine's 90-day interval is a preliminary filter, not medical clearance. A qualified blood-bank professional determines final donor eligibility.</p>
              <div className="become-donor"><span className="donor-heart"><Heart size={24} fill="currentColor" /></span><div><b>Could someone nearby need you?</b><p>Joining takes a couple of minutes. Showing up can mean everything.</p></div><button className="button button-dark" onClick={manageDonorProfile}>{user?.role === "donor" ? "Update my profile" : "Become a donor"} <ArrowRight size={15} /></button></div>
            </section>

            <section id="inventory" className="content-section public-inventory-section">
              <div className="section-heading">
                <div><div className="eyebrow">LIVE FACILITY STOCK</div><h2>Blood bank stock,<br /><em>near your community.</em></h2></div>
                <div className="heading-side"><p>Verified hospitals and blood banks can publish available units by blood group and expiry date. Confirm current stock directly with the facility.</p></div>
              </div>
              <label className="stock-quick-search">
                <Search size={18} aria-hidden="true" />
                <input aria-label="Search blood bank stock" value={stockQuery} onChange={(event) => setStockQuery(event.target.value)} placeholder="Search by blood group, hospital, city, or area" />
                {stockQuery && <button type="button" className="button-text" onClick={() => setStockQuery("")}>Clear</button>}
              </label>
              <div className="blood-type-overview" aria-label="Blood stock by blood type">
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => {
                  const units = publicInventory.filter((entry) => entry.bloodGroup === group).reduce((total, entry) => total + (Number(entry.units) || 0), 0);
                  return <button key={group} type="button" className={`blood-type-card ${stockFilters.bloodGroup === group ? "active" : ""}`} aria-pressed={stockFilters.bloodGroup === group} onClick={() => setStockFilters((current) => ({ ...current, bloodGroup: group }))}><span className="blood-type-card-label">{group}</span><b>{units} {units === 1 ? "unit" : "units"}</b></button>;
                })}
              </div>
              <div className="blood-type-filters" aria-label="Filter stock by blood type">
                {groups.map((group) => <button key={group} type="button" className={`blood-type-chip ${stockFilters.bloodGroup === group ? "active" : ""}`} aria-pressed={stockFilters.bloodGroup === group} onClick={() => setStockFilters((current) => ({ ...current, bloodGroup: group }))}>{group}</button>)}
              </div>
              <div className="search-panel stock-search">
                <label><span>Blood group</span><select value={stockFilters.bloodGroup} onChange={(event) => setStockFilters((current) => ({ ...current, bloodGroup: event.target.value }))}>{groups.map((group) => <option key={group}>{group}</option>)}</select></label>
                <label><span>City</span><input value={stockFilters.city} onChange={(event) => setStockFilters((current) => ({ ...current, city: event.target.value }))} placeholder="Any city" /></label>
                <label><span>Hospital or blood bank</span><input value={stockFilters.hospital} onChange={(event) => setStockFilters((current) => ({ ...current, hospital: event.target.value }))} placeholder="Search facilities" /></label>
                <button className="button-text" onClick={() => { setStockFilters({ bloodGroup: "Any", city: "", hospital: "" }); setStockQuery(""); }}>Clear filters</button>
              </div>
              {visibleStock.length ? <div className="stock-grid">{visibleStock.slice(0, 9).map((entry) => <article className="stock-card" key={entry.id}><div className="stock-card-top"><span className="blood-pill">{entry.bloodGroup}</span><b>{entry.units} {entry.units === 1 ? "unit" : "units"}</b></div><h3>{entry.hospitalName}</h3><p><MapPin size={14} /> {entry.area}, {entry.city}</p><small>Expires {dateLabel(entry.expiresAt)}</small><div className="stock-card-actions">{entry.contactPhone && <a className="button button-outline button-compact" href={`tel:${entry.contactPhone}`}>Contact facility</a>}{user?.role === "hospital" && entry.hospitalId !== user.id && <button className="button button-outline button-compact" onClick={() => requestBloodTransfer(entry)}>Request transfer</button>}{user && entry.hospitalId !== user.id && <button className="report-button" onClick={() => reportAccount({ id: entry.hospitalId, name: entry.hospitalName })}>Report facility</button>}</div></article>)}</div> : <EmptyState compact icon={<Droplet />} title="No available stock matches" text="Try changing the blood group, city, or facility name." />}
              <p className="medical-disclaimer"><CircleHelp size={15} /> Stock is self-reported by facilities and can change quickly. Verify availability directly before coordinating care.</p>
            </section>

            <section id="map" className="map-section">
              <div className="map-copy"><div className="eyebrow">HELP IS CLOSER THAN YOU THINK</div><h2>Hope has a<br /><em>neighborhood.</em></h2><p>See active requests and willing donors in your community. Donor map pins are approximate and appear only when a donor opts in.</p>
                <div className="map-legend"><span><i className="legend-donor" /> Available donors</span><span><i className="legend-request" /> Active requests</span></div>
                <div className="map-privacy"><ShieldCheck size={17} /><span><b>Your privacy comes first</b><small>Donor map points are approximate. Exact home locations are never shown.</small></span></div>
              </div>
              <Suspense fallback={<div className="map-empty" role="status">Loading community map…</div>}>
                <MapPanel donors={mapDonors} requests={activeRequests} />
              </Suspense>
            </section>

            <section id="compatibility" className="content-section compatibility-section">
              <div className="section-heading">
                <div><div className="eyebrow">A QUICK REFERENCE</div><h2>Blood types have<br /><em>their own language.</em></h2></div>
                <div className="heading-side"><p>Compatibility can vary with clinical circumstances. Use this chart as a general guide, not a substitute for blood-bank testing.</p></div>
              </div>
              <div className="compat-table-wrap"><table className="compat-table"><thead><tr><th>Blood type</th><th>Can donate to</th><th>Can receive from</th></tr></thead><tbody>{bloodCompatibility.map((item) => <tr key={item.group}><td><span className={item.group === "O−" ? "blood-pill universal" : "blood-pill"}>{item.group}</span>{item.group === "O−" && <small className="universal-label">Universal red-cell donor</small>}</td><td>{item.canGive}</td><td>{item.canReceive}</td></tr>)}</tbody></table></div>
            </section>

            <section className="closing-cta">
              <div className="cta-mark"><Droplet size={30} fill="currentColor" /></div><div><div className="eyebrow">BE SOMEONE'S GOOD NEWS</div><h2>One small yes can<br />change <em>everything.</em></h2><p>Connecting donors. Saving lives. One drop at a time.</p></div>
              <div className="cta-buttons"><button className="button button-light" onClick={manageDonorProfile}>I want to help <ArrowRight size={16} /></button><button className="button button-ghost-light" onClick={beginRequest}>I need a donor</button></div>
            </section>
          </main>
          <footer className="site-footer"><a href="#home" className="brand footer-brand" onClick={(event) => { event.preventDefault(); sectionLink("home"); }}><span className="brand-mark"><Droplet size={19} fill="currentColor" /></span><span className="brand-copy"><b>LifeLine</b><small>Every second matters.</small></span></a><p>Made with care, for the moments that matter most.</p><div><button onClick={() => sectionLink("compatibility")}>Compatibility guide</button><span>© {new Date().getFullYear()} LifeLine</span></div></footer>
        </>
      )}

      {modal === "auth" && <Modal title={authMode === "login" ? "Welcome back" : "Be someone's lifeline"} onClose={() => setModal("")} intro={authMode === "login" ? "Sign in to pick up where you left off." : "Create your account and join a community that cares."}>
        <div className="auth-tabs"><button className={authMode === "login" ? "selected" : ""} onClick={() => { setAuthMode("login"); setError(""); }}>Sign in</button><button className={authMode === "register" ? "selected" : ""} onClick={() => { setAuthMode("register"); setError(""); }}>Create account</button></div>
        {authMode === "register" && <div className="role-picker"><button className={authRole === "donor" ? "selected" : ""} onClick={() => { setAuthRole("donor"); setForm({ ...blankDonor }); }}>Blood donor</button><button className={authRole === "patient" ? "selected" : ""} onClick={() => { setAuthRole("patient"); setForm({ ...blankDonor }); }}>Patient</button><button className={authRole === "hospital" ? "selected" : ""} onClick={() => { setAuthRole("hospital"); setForm({ ...blankDonor }); }}>Hospital / blood bank</button></div>}
        <form className="form-stack" onSubmit={submitAuth}>
          {authMode === "register" && <label>Your name<input name="name" value={form.name} onChange={setField} required minLength="2" maxLength="80" autoComplete="name" placeholder="How should we address you?" /></label>}
          <label>Email address<input name="email" type="email" value={form.email} onChange={setField} required autoComplete="email" placeholder="you@example.com" /></label>
          <label>Password<input name="password" type="password" value={form.password} onChange={setField} required minLength="8" autoComplete={authMode === "login" ? "current-password" : "new-password"} placeholder="At least 8 characters" /></label>
          {authMode === "register" && authRole === "donor" && <DonorFields form={form} onChange={setField} />}
          {authMode === "register" && authRole === "hospital" && <HospitalFields form={form} onChange={setField} />}
          {error && <div className="inline-error">{error}</div>}
          <button className="button button-primary form-submit" disabled={loading}>{loading ? "One moment…" : authMode === "login" ? "Sign in securely" : "Create my account"} <ArrowRight size={16} /></button>
          <p className="form-privacy"><ShieldCheck size={14} /> Your personal details stay private.</p>
        </form>
      </Modal>}

      {modal === "request" && <Modal title="Post a blood request" onClose={() => setModal("")} intro="Share the essentials. We'll notify matching donors nearby.">
        <form className="form-stack" onSubmit={submitRequest}>
          <label>Patient name or initials<input name="patientName" value={requestForm.patientName} onChange={setRequestField} required placeholder="e.g. Riya S." /></label>
          <div className="form-row"><label>Blood group<select name="bloodGroup" value={requestForm.bloodGroup} onChange={setRequestField}>{groups.filter((item) => item !== "Any").map((group) => <option key={group}>{group}</option>)}<option>Any</option></select></label><label>Units needed<input name="units" type="number" min="1" max="20" value={requestForm.units} onChange={setRequestField} required /></label></div>
          <label>Hospital or blood bank<input name="hospital" value={requestForm.hospital} onChange={setRequestField} required placeholder="Hospital name" /></label>
          <div className="form-row"><label>City<input name="city" value={requestForm.city} onChange={setRequestField} required placeholder="City" /></label><label>Area<input name="area" value={requestForm.area} onChange={setRequestField} required placeholder="Neighborhood" /></label></div>
          <div className="form-row"><label>Needed by<input name="neededBy" type="datetime-local" value={requestForm.neededBy} onChange={setRequestField} required min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,16)} /></label><label>Urgency<select name="urgency" value={requestForm.urgency} onChange={setRequestField}><option>Critical</option><option>Urgent</option><option>Routine</option></select></label></div>
          <div className="request-location-capture"><button type="button" className="button button-outline button-compact" onClick={useCurrentRequestLocation}><MapPin size={14} /> {requestForm.latitude ? "Update approximate location" : "Share approximate location"}</button><small>{requestForm.latitude ? "Used for donor alerts only; not stored or shown on the request. Donors within 25 km or the same area can be alerted." : "Optional: alerts donors within 25 km or the same area. Location is not stored; otherwise matching uses city and area."}</small></div>
          <label>Additional information <span className="optional">(optional)</span><textarea name="notes" value={requestForm.notes} onChange={setRequestField} maxLength="500" rows="3" placeholder="Anything donors should know. Please don't include sensitive medical details." /></label>
          <div className="form-note"><ShieldCheck size={15} /> Please coordinate with your hospital's blood bank. LifeLine is a community connection service, not a medical provider.</div>
          {error && <div className="inline-error">{error}</div>}
          <button className="button button-primary form-submit" disabled={loading}>{loading ? "Posting…" : "Post request"} <ArrowRight size={16} /></button>
        </form>
      </Modal>}

      {modal === "profile" && profile && <ProfileModal profile={profile} onClose={() => setModal("")} onSave={async (values) => {
        try {
          const updated = await api("/auth/me", { method: "PATCH", body: values });
          setProfile(updated.user);
          setModal("");
          setNotice("Your donor profile has been updated.");
          await loadDonors();
          setMapDonors((await api("/donors/map")).donors);
        } catch (err) { setError(err.message); }
      }} />}
      {qrRequest && <EmergencyQrModal request={qrRequest} onClose={() => setQrRequest(null)} />}
    </div>
  );
}

function DonorFields({ form, onChange }) {
  return <>
    <label>Age<input name="age" type="number" min="1" max="120" step="1" value={form.age} onChange={onChange} required /></label>
    <div className="form-row"><label>Blood group<select name="bloodGroup" value={form.bloodGroup} onChange={onChange}>{groups.filter((item) => item !== "Any").map((group) => <option key={group}>{group}</option>)}</select></label><label>Phone<input name="phone" type="tel" value={form.phone} onChange={onChange} required placeholder="+91 98765 43210" /></label></div>
    <div className="form-row"><label>City<input name="city" value={form.city} onChange={onChange} required placeholder="Your city" /></label><label>Area<input name="area" value={form.area} onChange={onChange} required placeholder="Your neighborhood" /></label></div>
    <label>Last donated <span className="optional">(leave blank if never donated)</span><input name="lastDonationAt" type="date" value={form.lastDonationAt} onChange={onChange} max={new Date().toISOString().slice(0,10)} /></label>
    <div className="location-entry"><div><b>Optional map pin</b><small>Coordinates are kept private and only an approximate point is shown if you opt in.</small></div><div className="form-row"><label>Latitude<input name="latitude" type="number" step="any" min="-90" max="90" value={form.latitude} onChange={onChange} placeholder="18.5204" /></label><label>Longitude<input name="longitude" type="number" step="any" min="-180" max="180" value={form.longitude} onChange={onChange} placeholder="73.8567" /></label></div><label className="check-label"><input name="mapConsent" type="checkbox" checked={form.mapConsent} onChange={onChange} /> Show my approximate location on the community map</label></div>
  </>;
}

function HospitalFields({ form, onChange }) {
  return <>
    <div className="form-note"><ShieldCheck size={15} /> Facility accounts must be verified by a platform administrator before they can manage stock or respond to requests.</div>
    <label>Facility type<select name="organizationType" value={form.organizationType} onChange={onChange}><option value="hospital">Hospital</option><option value="blood-bank">Blood bank</option></select></label>
    <label>Contact phone<input name="phone" type="tel" value={form.phone} onChange={onChange} required placeholder="+91 98765 43210" /></label>
    <label className="check-label"><input name="publicContactPhone" type="checkbox" checked={form.publicContactPhone} onChange={onChange} /> Allow this facility phone to appear on public stock listings after verification</label>
    <div className="form-row"><label>City<input name="city" value={form.city} onChange={onChange} required /></label><label>Area<input name="area" value={form.area} onChange={onChange} required /></label></div>
  </>;
}

function RequestCard({ request, user, onStatus, onReport, onHelp, onQr }) {
  const urgency = request.urgency.toLowerCase();
  const canManage = user && (
    user.role === "superAdmin" ||
    (user.role === "hospital" && user.isVerified && request.city?.toLowerCase() === user.city?.toLowerCase()) ||
    (user.role === "patient" && (request.requester?.toString?.() === user.id || request.requester === user.id))
  );
  const statuses = ["Pending", "In Progress", "Fulfilled", ...(user && ["patient", "superAdmin"].includes(user.role) ? ["Cancelled"] : [])];
  return <article className={`request-card urgency-${urgency}`}>
    <div className="request-top"><span className={`urgency-tag ${urgency}`}><i />{request.urgency}</span><span className={`status-tag ${request.status.replace(" ", "-").toLowerCase()}`}>{request.status}</span></div>
    <div className="request-blood"><span className="blood-big">{request.bloodGroup}</span><span><b>{request.units} {request.units === 1 ? "unit" : "units"}</b><small>of blood needed</small></span></div>
    <h3>Blood request</h3>
    <div className="request-location"><Hospital size={15} /><span><b>{request.hospital}</b><small>{request.area}, {request.city}</small></span></div>
    <div className="request-time"><Clock3 size={15} /><span>Needed by <b>{dateLabel(request.neededBy, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</b></span></div>
    <div className="request-card-bottom">{canManage ? <select aria-label="Update request status" value={request.status} onChange={(event) => onStatus(request, event.target.value)}>{statuses.map((status) => <option key={status}>{status}</option>)}</select> : user?.role === "donor" || !user ? <button className="help-button" onClick={() => onHelp(request)}>I can help <ArrowRight size={14} /></button> : <span className="requester-label">For local patients</span>}
      {request.verificationStatus === "verified" && ["Pending", "In Progress"].includes(request.status) && <button className="request-qr-button" onClick={() => onQr(request)} aria-label="Show emergency QR code"><QrCode size={16} /><span>Emergency QR</span></button>}
      {user && !canManage && <button className="report-button" onClick={() => onReport(request)} aria-label="Report request">Report</button>}
    </div>
  </article>;
}

function DonorCard({ donor, index, onReport, onRequest, canRequest, currentUserId }) {
  const initials = donor.name.split(" ").map((word) => word[0]).slice(0,2).join("");
  const colors = ["sage", "lavender", "peach", "blue"];
  return <article className="donor-card"><div className="donor-card-top"><span className={`donor-avatar ${colors[index % colors.length]}`}>{initials}</span><span className="available-badge"><i /> Available</span></div><h3>{donor.name}</h3><div className="donor-meta"><MapPin size={14} />{donor.area}, {donor.city}</div><div className="donor-card-bottom"><span className="blood-pill">{donor.bloodGroup}</span><span className="privacy-tag"><ShieldCheck size={13} /> Contact private</span></div>{canRequest && <button className="button button-outline button-compact" onClick={() => onRequest(donor)}>Post a request in this area</button>}{currentUserId !== donor.id && <button className="report-button" onClick={() => onReport(donor)}>Report account</button>}</article>;
}

function AlternativeFacilities({ entries, onViewStock }) {
  return <section className="alternative-facilities">
    <div><div className="eyebrow">NEXT BEST OPTION</div><h3>Check connected blood banks</h3><p>No matching donors appeared. Verified facilities report stock that may match your search; please call to confirm availability.</p></div>
    <div className="alternative-facility-list">{entries.map((entry) => <div className="alternative-facility" key={entry.id}><span className="blood-pill">{entry.bloodGroup}</span><b>{entry.units} units</b><span>{entry.hospitalName} · {entry.area}, {entry.city}</span>{entry.contactPhone && <a href={`tel:${entry.contactPhone}`}>Contact facility</a>}</div>)}</div>
    <button className="button button-outline button-compact" onClick={onViewStock}>View facility stock <ArrowRight size={14} /></button>
  </section>;
}

function EmergencyPublicPage({ request, loading = false, error = "" }) {
  return <main className="emergency-public-page"><section className="emergency-public-card">
    <span className="emergency-verified"><ShieldCheck size={16} /> Verified active emergency request</span>
    {loading ? <><h1>Loading emergency details…</h1><p>Please wait while LifeLine verifies this request.</p></> : error ? <><h1>Request unavailable</h1><p>{error} Only verified and active requests can be opened from an emergency QR code.</p><a className="button button-primary" href="/">Open LifeLine</a></> : <><div className="eyebrow">{request.urgency.toUpperCase()} · NEEDED BY {dateLabel(request.neededBy, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div><h1>{request.bloodGroup} blood needed</h1><p className="emergency-public-units">{request.units} {request.units === 1 ? "unit" : "units"} · {request.status}</p><div className="emergency-public-detail"><span>{request.hospital}</span><span>{request.area}, {request.city}</span></div><p>Contact the named hospital or blood bank directly to confirm stock and coordinate care. Patient contact and identity details are not shown.</p><a className="button button-primary" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${request.hospital}, ${request.area}, ${request.city}`)}`} target="_blank" rel="noreferrer"><MapPin size={15} /> Open hospital location</a></>}
  </section></main>;
}

function EmergencyQrModal({ request, onClose }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const url = new URL("/", window.location.origin);
  url.searchParams.set("emergency", request.id);
  const shareUrl = url.toString();
  async function copyLink() {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      const input = document.createElement("textarea");
      input.value = shareUrl;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      input.select();
      const success = document.execCommand("copy");
      input.remove();
      if (!success) throw new Error("Unable to copy the emergency link.");
      setCopied(true);
    }
  }
  return <Modal title="Verified emergency QR" intro="Scan to open the verified request details. The link only reveals information safe for public coordination." onClose={onClose}>
    <div className="emergency-qr-content"><div className="emergency-qr-code"><QRCodeSVG value={shareUrl} size={224} level="M" includeMargin /></div><div className="emergency-qr-summary"><span className="blood-pill">{request.bloodGroup}</span><b>{request.hospital}</b><span>{request.area}, {request.city}</span><span>{request.units} {request.units === 1 ? "unit" : "units"} · {request.urgency}</span><small>Patient contact and private medical details are never included.</small></div>{copyError && <div className="inline-error">{copyError}</div>}<button className="button button-outline button-compact" onClick={() => copyLink().catch((err) => setCopyError(err.message))}>{copied ? "Link copied" : "Copy emergency link"}</button></div>
  </Modal>;
}

function Dashboard({
  user, profile, notifications, requests, onProfile, onMarkRead, onRequestStatus, onNewRequest, onSignOut, onAvailability, onQrRequest,
  donorBenefits, pendingDonations, recognitionData, onSavePreferences, onSaveGalleryConsent, onUploadGalleryPhoto, onRemoveGalleryPhoto,
  onConfirmDonation, onRedeemCheckup, onSaveFacilityContact,
  reports, onReview, inventory, onSaveInventory, onDeleteInventory, onHospitalRespond,
  adminUsers, onManagedAccount, accountReports, onAccountReport, adminStats, onLoadMoreAccounts, adminUsersHasMore,
  onSaveManagedDonor, recognitionReview, anniversaryAdminData, onReviewRecognition, onAddDonorPrize,
  bloodTransfers, onUpdateBloodTransfer,
}) {
  const mine = requests.filter((request) => user.role === "patient" &&
    (request.requester?.toString?.() === user.id || request.requester === user.id));
  const localRequests = requests.filter((request) =>
    isCurrentRequest(request) &&
    request.city?.toLowerCase() === user.city?.toLowerCase()
  );
  const roleTitle = {
    donor: "Blood donor",
    patient: "Patient",
    hospital: "Hospital / blood bank admin",
    superAdmin: "Super admin",
  }[user.role];
  const awaitingVerification = ["donor", "hospital"].includes(user.role) && !user.isVerified;

  return <main className="dashboard-page">
    <div className="dashboard-banner">
      <div className="eyebrow">{roleTitle.toUpperCase()}</div>
      <h1>Good to see you, <em>{user.name.split(" ")[0]}.</em></h1>
      <p>Small acts of care make a world of difference.</p>
      {awaitingVerification && <p className="verification-banner">Your account is pending verification. Management and matching features unlock after approval.</p>}
      <div className="dashboard-actions">
        {user.role === "donor" && <button className="button button-primary" onClick={onProfile}>Update donor profile <ArrowRight size={15} /></button>}
        {(user.role === "patient" || (user.role === "hospital" && user.isVerified)) && <button className="button button-primary" onClick={onNewRequest}>Post emergency request <Plus size={15} /></button>}
        <button className="button button-outline" onClick={onSignOut}><LogOut size={15} /> Sign out</button>
      </div>
    </div>
    <div className="dashboard-grid">
      {user.role === "donor" && <section className="dashboard-card profile-summary"><div className="dashboard-card-title"><h2>Donor profile</h2><button onClick={onProfile}>Edit</button></div>{profile ? <><div className="profile-blood"><span className="blood-big">{profile.bloodGroup}</span><div><b>{profile.isAvailable ? "Available to help" : "Taking a break"}</b><small>{profile.city}, {profile.area}</small></div></div><div className="profile-detail"><span>Availability</span><button className={`availability-toggle ${profile.isAvailable ? "availability-toggle-on" : ""}`} type="button" aria-pressed={profile.isAvailable} onClick={() => onAvailability(!profile.isAvailable)}><i />{profile.isAvailable ? "Available" : "Unavailable"}</button></div><div className="profile-detail"><span>Verification</span><b className={profile.isVerified ? "text-green" : "text-amber"}>{profile.isVerified ? "Verified" : "Pending"}</b></div><div className="profile-detail"><span>Last donation</span><b>{dateLabel(profile.lastDonationAt)}</b></div><div className="profile-detail"><span>Preliminary status</span><b className={profile.eligible ? "text-green" : "text-amber"}>{profile.eligible ? "Passes 90-day interval check" : `Available ${dateLabel(profile.nextEligibleDate)}`}</b></div><p className="small-disclaimer">Preliminary only—not medical clearance.</p></> : <p>Loading your donor profile…</p>}</section>}
      {user.role === "donor" && <section className="dashboard-card"><div className="dashboard-card-title"><h2>Requests that may match</h2><span className="dashboard-count">{notifications.filter((n) => !n.readAt && n.request?.isActive).length} active</span></div>{notifications.length ? <div className="notification-list">{notifications.slice(0,6).map((item) => <button key={item.id} className={`notification-item ${item.readAt ? "" : "unread"}`} onClick={() => onMarkRead(item)}><span className="notification-icon"><Droplet size={16} fill="currentColor" /></span><span><b>{item.request?.bloodGroup || "Blood"} needed nearby</b><small>{item.request?.hospital} · {item.request?.area}, {item.request?.city}</small><small>{item.request?.isActive ? `Needed by ${dateLabel(item.request?.neededBy)}` : "This request is no longer active."}</small></span><ChevronDown size={14} /></button>)}</div> : <EmptyState compact icon={<Bell />} title="You're all caught up" text="We'll let you know when a new request matches your profile." />}</section>}
      {user.role === "donor" && <DonationBenefitsPanel benefits={donorBenefits} donorName={user.name} recognitionData={recognitionData} />}
      {user.role === "donor" && <RecognitionDashboardPanel
        data={recognitionData} donorName={user.name} bloodGroup={profile?.bloodGroup || user.bloodGroup}
        onSavePreferences={onSavePreferences} onSaveGalleryConsent={onSaveGalleryConsent}
        onUploadPhoto={onUploadGalleryPhoto} onRemovePhoto={onRemoveGalleryPhoto}
      />}
      {user.role === "patient" && <section className="dashboard-card"><div className="dashboard-card-title"><h2>Your requests</h2><button onClick={onNewRequest}>+ New</button></div>{mine.length ? mine.map((request) => <div className="my-request-block" key={request._id || request.id}><div className="my-request"><div><b>{request.bloodGroup} · {request.hospital}</b><small>{request.area}, {request.city} · {dateLabel(request.neededBy)}{!isCurrentRequest(request) && !["Fulfilled", "Cancelled"].includes(request.status) ? " · Expired" : ""}</small></div><div className="patient-request-actions">{request.verificationStatus === "verified" && isCurrentRequest(request) && <button className="request-qr-button" onClick={() => onQrRequest(request)} aria-label="Show emergency QR code"><QrCode size={16} /><span>Emergency QR</span></button>}<select aria-label="Update request status" value={request.status} disabled={request.verificationStatus === "removed" || ["Fulfilled", "Cancelled"].includes(request.status)} onChange={(event) => onRequestStatus({ ...request, id: request._id || request.id }, event.target.value)}>{patientRequestStatusOptions(request).map((status) => <option key={status}>{status}</option>)}</select></div></div>{request.responses?.length > 0 && <div className="response-list"><b>{request.responses.length} donor{request.responses.length === 1 ? "" : "s"} offered to help</b>{request.responses.map((response, index) => <span key={`${response.name}-${index}`}>{response.name} · <a href={`tel:${response.phone}`}>{response.phone}</a></span>)}</div>}{request.hospitalResponses?.length > 0 && <div className="response-list hospital-response-list"><b>Facility availability</b>{request.hospitalResponses.map((response, index) => <span key={`${response.hospitalName}-${index}`}><strong>{response.hospitalName}</strong> · {response.availableUnits} units available{response.message && ` · ${response.message}`}</span>)}</div>}</div>) : <EmptyState compact icon={<HeartHandshake />} title="No requests posted yet" text="Create a request and notify matching donors." />}</section>}
      {user.role === "hospital" && <HospitalInventoryPanel inventory={inventory} onSave={onSaveInventory} onDelete={onDeleteInventory} verified={user.isVerified} />}
      {user.role === "hospital" && <FacilityContactPanel enabled={profile?.publicContactPhone === true} onSave={onSaveFacilityContact} />}
      {user.role === "hospital" && <HospitalBloodTransferPanel transfers={bloodTransfers} onUpdate={onUpdateBloodTransfer} verified={user.isVerified} />}
      {user.role === "hospital" && <DonationConfirmationsPanel donations={pendingDonations} onConfirm={onConfirmDonation} verified={user.isVerified} />}
      {user.role === "hospital" && user.checkupPartner && <CheckupRedemptionPanel onRedeem={onRedeemCheckup} />}
      {user.role === "hospital" && <section className="dashboard-card hospital-requests-card"><div className="dashboard-card-title"><h2>Incoming local requests</h2><span className="dashboard-count">{localRequests.length} active</span></div>{!user.isVerified ? <EmptyState compact icon={<ShieldCheck />} title="Verification required" text="A platform administrator must verify your facility before you can manage requests." /> : localRequests.length ? localRequests.slice(0, 10).map((request) => <HospitalRequestCard key={request.id} request={request} isOwner={request.requester?.toString?.() === user.id || request.requester?._id?.toString?.() === user.id} onStatus={onRequestStatus} onRespond={onHospitalRespond} />) : <EmptyState compact icon={<Hospital />} title="No active local requests" text="New emergency requests in your city will appear here." />}</section>}
      {user.role === "superAdmin" && <AdminSummary stats={adminStats} />}
      {user.role === "superAdmin" && <RecognitionAdminPanel
        queue={recognitionReview} anniversaryData={anniversaryAdminData}
        donors={adminUsers.filter((account) => account.role === "donor")}
        onReview={onReviewRecognition} onAddPrize={onAddDonorPrize}
      />}
      {user.role === "superAdmin" && <section className="dashboard-card"><div className="dashboard-card-title"><h2>Emergency requests</h2><span className="dashboard-count">{requests.filter((request) => isCurrentRequest(request)).length} active</span></div>{requests.filter((request) => isCurrentRequest(request)).slice(0, 8).map((request) => <div className="moderation-item" key={request.id}><div><b>{request.bloodGroup} · {request.hospital} — {request.area}, {request.city}</b><small>{request.patientName} · {request.urgency} · needed {dateLabel(request.neededBy)}</small></div><select aria-label="Update request status" value={request.status} onChange={(event) => onRequestStatus(request, event.target.value)}>{patientRequestStatusOptions(request).map((status) => <option key={status}>{status}</option>)}</select></div>)}</section>}
      {user.role === "superAdmin" && <section className="dashboard-card"><div className="dashboard-card-title"><h2>Requests to review</h2><span className="dashboard-count">{reports.length} open reports</span></div>{reports.length ? reports.map((request) => <div className="moderation-item" key={request.id}><div><b>{request.bloodGroup} · {request.hospital} — {request.area}, {request.city}</b><small>{request.patientName} · posted by {request.requesterName}</small>{request.reports.map((report, index) => <p key={index}>“{report.reason}”</p>)}</div><div className="moderation-actions"><button onClick={() => onReview(request, "verify")}>Verify</button><button onClick={() => onReview(request, "remove")}>Remove</button></div></div>) : <EmptyState compact icon={<ShieldCheck />} title="No reports to review" text="Reported requests will appear here for moderation." />}</section>}
      {user.role === "superAdmin" && <AccountReportsPanel reports={accountReports} onAction={onAccountReport} />}
      {user.role === "superAdmin" && <DonorManagementPanel onSave={onSaveManagedDonor} onAction={onManagedAccount} />}
      {user.role === "superAdmin" && <ManagedAccountsPanel users={adminUsers} onAction={onManagedAccount} onLoadMore={onLoadMoreAccounts} hasMore={adminUsersHasMore} />}
      <section className="dashboard-card safety-card"><span className="safety-icon"><ShieldCheck size={22} /></span><h2>Care starts with safety.</h2><p>LifeLine helps people find one another. All donations must be coordinated with licensed blood-bank professionals, who confirm medical eligibility and compatibility.</p><div className="safety-line"><Check size={15} /> Your phone and email stay private</div><div className="safety-line"><Check size={15} /> You control your availability and map consent</div><div className="safety-line"><Check size={15} /> Report suspicious accounts and requests</div></section>
    </div>
  </main>;
}

function DonationBenefitsPanel({ benefits, donorName, recognitionData }) {
  if (!benefits) return <section className="dashboard-card donor-benefits-card"><p>Loading your verified donation benefits…</p></section>;
  const currentYear = benefits.checkups;
  return <section className="dashboard-card donor-benefits-card">
    <div className="dashboard-card-title"><h2>Your donor rewards</h2><span className="dashboard-count">{benefits.year}</span></div>
    <div className="donor-reward-summary">
      <div><b>{benefits.points.toLocaleString()}</b><span>LifeLine points</span></div>
      <div><b>{benefits.donationCount}</b><span>Verified donations</span></div>
      <div><b>{Math.max(0, currentYear.entitled - currentYear.redeemed)}</b><span>Checkups left this year</span></div>
    </div>
    <h3 className="benefit-subheading">Milestone recognition</h3>
    <div className="reward-milestones">{benefits.milestones.map((milestone) => {
      const achievement = recognitionData?.achievements.find((item) => item.milestone === milestone.count);
      const state = achievement?.status === "approved" ? "Approved" : achievement?.status === "rejected" ? "Not approved" : achievement ? "Awaiting admin approval" : milestone.unlocked ? "Eligible for review" : "In progress";
      return <div className={`reward-milestone ${achievement?.status === "approved" ? "reward-unlocked" : ""}`} key={milestone.count}><Award size={17} /><span><b>{milestone.title}</b><small>{milestone.prize || "Milestone recognition"}</small><small>{milestone.count} verified donation{milestone.count === 1 ? "" : "s"} · {state}</small></span></div>;
    })}</div>
    <p className="benefit-disclaimer">Milestone badges and sponsored prizes require admin review; prizes depend on participating sponsors and facilities.</p>
    <h3 className="benefit-subheading">Three annual checkups</h3>
    {currentYear.entitled ? <div className="checkup-vouchers">{currentYear.vouchers.map((voucher) => <div className={`checkup-voucher ${voucher.redeemedAt ? "voucher-redeemed" : ""}`} key={voucher.number}><span><b>Checkup {voucher.number}</b><small>{voucher.redeemedAt ? `Redeemed ${dateLabel(voucher.redeemedAt)}` : "Show this one-time code at a partner"}</small></span><code>{voucher.redeemedAt ? voucher.partnerName || "Redeemed" : voucher.code}</code></div>)}</div> : <EmptyState compact icon={<HeartHandshake />} title="Checkups unlock after your first verified donation this year" text="The benefit resets each calendar year. Only confirmed donations count." />}
    <p className="benefit-disclaimer">Each eligible donor receives up to 3 checkup vouchers per calendar year. Use only at a participating LifeLine partner; confirm that a free checkup is available before visiting.</p>
    <h3 className="benefit-subheading">Your participating facilities</h3>
    {benefits.partners.length ? <div className="partner-list">{benefits.partners.map((partner) => <div className="partner-row" key={partner.id}><Hospital size={15} /><span><b>{partner.name}</b><small>{partner.area}, {partner.city}</small></span></div>)}</div> : <p className="benefit-disclaimer">No checkup partners are listed yet. A super admin must designate a verified facility before vouchers can be redeemed.</p>}
    <h3 className="benefit-subheading">Verified donation certificates</h3>
    {benefits.donations.length ? <div className="certificate-list">{benefits.donations.map((donation) => <DonationCertificate key={donation.id} donation={donation} donorName={donorName} />)}</div> : <EmptyState compact icon={<Award />} title="Your certificate will appear here" text="A verified hospital or blood bank must confirm a completed donation first." />}
  </section>;
}

function RecognitionDashboardPanel({ data, donorName, bloodGroup, onSavePreferences, onSaveGalleryConsent, onUploadPhoto, onRemovePhoto }) {
  const [preferences, setPreferences] = useState({
    anniversaryEnabled: true,
    inApp: true,
    email: true,
    whatsapp: false,
    emergencyInApp: true,
    emergencyEmail: false,
  });
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  useEffect(() => {
    if (data?.preferences) setPreferences(data.preferences);
  }, [data?.preferences]);

  async function savePreferences() {
    setSavingPreferences(true);
    try { await onSavePreferences(preferences); }
    finally { setSavingPreferences(false); }
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try { await onUploadPhoto(file); }
    finally { setUploading(false); }
  }

  if (!data) return <section className="dashboard-card recognition-dashboard-card"><p>Loading your donor recognition profile…</p></section>;
  const statusLabel = (status) => status === "approved" || status === "issued" ? "Approved" : status === "rejected" ? "Not approved" : "Awaiting admin approval";

  return <section className="dashboard-card recognition-dashboard-card">
    <div className="dashboard-card-title"><h2>Donor appreciation & recognition</h2><span className="dashboard-count">{data.donationCount} approved donations</span></div>
    <div className="recognition-profile">
      {data.photo ? <img src={data.photo} alt={`${donorName} profile`} /> : <span className="recognition-avatar">{donorName[0]}</span>}
      <div><b>{donorName}</b><span>{bloodGroup || "Blood group not set"}</span><small>Photo status: {data.photo ? statusLabel(data.photoStatus) : "No photo uploaded"}</small></div>
    </div>
    <div className="recognition-photo-controls">
      <label className="consent-toggle"><input type="checkbox" checked={data.publicConsent} onChange={(event) => onSaveGalleryConsent(event.target.checked)} /><span>Allow my name, blood group, donation dates, awards, and photo to appear in “Our Real-Life Heroes” after admin approval.</span></label>
      <label className="button button-outline button-compact upload-photo-button">{uploading ? "Uploading…" : "Upload a photo"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={!data.publicConsent || uploading} onChange={upload} /></label>
      {data.photo && <button className="button-text" onClick={onRemovePhoto}>Remove my photo</button>}
      {data.photo && data.photoStatus === "pending" && <small className="recognition-note">Your updated photo is hidden until an admin approves it.</small>}
    </div>
    <div className="recognition-upcoming">
      <span><Clock3 size={17} /> Next donation anniversary</span>
      <b>{data.nextAnniversary ? dateLabel(data.nextAnniversary, { month: "long", day: "numeric", year: "numeric" }) : "Available after your first verified donation"}</b>
    </div>
    <div className="recognition-preferences">
      <h3>Anniversary wishes</h3>
      <label><input type="checkbox" checked={preferences.anniversaryEnabled} onChange={(event) => setPreferences((current) => ({ ...current, anniversaryEnabled: event.target.checked }))} /> Receive annual anniversary wishes</label>
      <div className="recognition-channel-list">
        <label><input type="checkbox" checked={preferences.inApp} disabled={!preferences.anniversaryEnabled} onChange={(event) => setPreferences((current) => ({ ...current, inApp: event.target.checked }))} /> In-app</label>
        <label><input type="checkbox" checked={preferences.email} disabled={!preferences.anniversaryEnabled} onChange={(event) => setPreferences((current) => ({ ...current, email: event.target.checked }))} /> Email</label>
        <label><input type="checkbox" checked={preferences.whatsapp} disabled={!preferences.anniversaryEnabled} onChange={(event) => setPreferences((current) => ({ ...current, whatsapp: event.target.checked }))} /> WhatsApp (when configured)</label>
        <button className="button button-outline button-compact" onClick={savePreferences} disabled={savingPreferences}>{savingPreferences ? "Saving…" : "Save settings"}</button>
      </div>
      <h3>Emergency donor alerts</h3>
      <p className="benefit-disclaimer">Alerts include request and hospital coordination details only. Donor contact information is never included.</p>
      <div className="recognition-channel-list">
        <label><input type="checkbox" checked={preferences.emergencyInApp} onChange={(event) => setPreferences((current) => ({ ...current, emergencyInApp: event.target.checked }))} /> In-app alerts</label>
        <label><input type="checkbox" checked={preferences.emergencyEmail} onChange={(event) => setPreferences((current) => ({ ...current, emergencyEmail: event.target.checked }))} /> Email alerts (optional opt-in)</label>
      </div>
    </div>
    <div className="recognition-history-block">
      <h3>Donation history</h3>
      {data.donations.length ? <div className="recognition-list">{data.donations.map((donation) => <div key={donation.id}><span>{dateLabel(donation.donatedAt)} · {statusLabel(donation.status)}</span>{donation.reviewNote && <small>{donation.reviewNote}</small>}</div>)}</div> : <p className="benefit-disclaimer">Verified donation records will appear here after the facility confirms and an admin reviews them.</p>}
    </div>
    <div className="recognition-list-columns">
      <div className="recognition-history-block"><h3>Certificates</h3>{data.certificates.length ? data.certificates.map((certificate) => <div className="recognition-document-row" key={certificate.id}><span><b>{certificate.certificateId}</b><small>{dateLabel(certificate.donatedAt)} · {statusLabel(certificate.status)}</small></span>{certificate.status === "approved" && certificate.donationApproved && <button className="button button-outline button-compact" onClick={() => downloadRecognitionCertificate(certificate, donorName).then(() => setDownloadError("")).catch((error) => setDownloadError(error.message))}>Download PDF</button>}</div>) : <p className="benefit-disclaimer">Certificates are prepared after your donation history has been approved.</p>}{downloadError && <p className="inline-error">{downloadError}</p>}</div>
      <div className="recognition-history-block"><h3>Achievements & prizes</h3>{data.achievements.length || data.rewards.length ? <div className="recognition-list">{data.achievements.map((achievement) => <div key={achievement.id}><span><Award size={14} /> {achievement.title} · {statusLabel(achievement.status)}</span></div>)}{data.rewards.map((reward) => <div key={reward.id}><span><Sparkles size={14} /> {reward.prize} · {statusLabel(reward.status)}</span></div>)}</div> : <p className="benefit-disclaimer">Achievements unlock at 1, 3, 5, and 10 admin-approved donations. Recognition milestones do not indicate medical eligibility.</p>}</div>
    </div>
    <div className="recognition-history-block">
      <h3>Anniversary notification history</h3>
      {data.anniversaryNotifications.length ? <div className="recognition-list">{data.anniversaryNotifications.map((item) => <div key={item.id}><span>{dateLabel(item.scheduledAt)} · {item.status}</span><small>In-app: {item.channels.inApp.status} · Email: {item.channels.email.status} · WhatsApp: {item.channels.whatsapp.status}</small>{item.message && <small className="anniversary-message">{item.message}</small>}</div>)}</div> : <p className="benefit-disclaimer">Your notification history will appear here after your first donation anniversary.</p>}
    </div>
    <p className="benefit-disclaimer">LifeLine does not recommend donation intervals. Only donate when a qualified medical professional confirms you are eligible.</p>
  </section>;
}

function RecognitionAdminPhoto({ id }) {
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api(`/recognition/admin/photo/${id}`)
      .then((response) => { if (active) setPhoto(response.photo); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [id]);
  return photo
    ? <img className="recognition-admin-photo" src={photo} alt="Donor-submitted photo awaiting review" />
    : <small className="recognition-note">{error || "Loading photo preview…"}</small>;
}

async function downloadRecognitionCertificate(certificate, donorName) {
  const [{ jsPDF }, { default: QRCode }] = await Promise.all([import("jspdf"), import("qrcode")]);
  const verificationUrl = `${(import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, "")}/api/recognition/certificates/${certificate.certificateId}`;
  const qrData = await QRCode.toDataURL(verificationUrl, { errorCorrectionLevel: "H", margin: 1, width: 160 });
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  pdf.setFillColor(250, 252, 249);
  pdf.rect(0, 0, 297, 210, "F");
  pdf.setDrawColor(31, 112, 90);
  pdf.setLineWidth(1.2);
  pdf.roundedRect(9, 9, 279, 192, 5, 5);
  pdf.setTextColor(31, 112, 90);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text("LIFELINE · EVERY SECOND MATTERS", 148.5, 35, { align: "center" });
  pdf.setTextColor(42, 61, 52);
  pdf.setFont("times", "bold");
  pdf.setFontSize(29);
  pdf.text("Certificate of Appreciation", 148.5, 67, { align: "center" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(12);
  pdf.setTextColor(108, 121, 112);
  pdf.text("Presented to", 148.5, 85, { align: "center" });
  pdf.setFont("times", "bold");
  pdf.setTextColor(31, 112, 90);
  pdf.setFontSize(25);
  pdf.text(donorName, 148.5, 102, { align: "center" });
  pdf.setFont("helvetica", "normal");
  pdf.setTextColor(75, 92, 82);
  pdf.setFontSize(12);
  pdf.text("In recognition of a verified blood donation made on", 148.5, 119, { align: "center" });
  pdf.setFont("helvetica", "bold");
  pdf.text(dateLabel(certificate.donatedAt), 148.5, 130, { align: "center" });
  pdf.setFontSize(9);
  pdf.text(`Certificate ID: ${certificate.certificateId}`, 148.5, 145, { align: "center" });
  pdf.addImage(qrData, "PNG", 244, 154, 25, 25);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text("Scan to verify certificate", 256.5, 184, { align: "center" });
  pdf.setFontSize(11);
  pdf.setTextColor(31, 112, 90);
  pdf.text("Thank you for helping your community.", 148.5, 166, { align: "center" });
  pdf.save(`lifeline-certificate-${certificate.certificateId}.pdf`);
}

function RecognitionAdminPanel({ queue, anniversaryData, donors, onReview, onAddPrize }) {
  const [donorId, setDonorId] = useState("");
  const [milestone, setMilestone] = useState("1");
  const [prize, setPrize] = useState("");
  const [busy, setBusy] = useState(false);
  const collections = [
    ["photos", "Photo approvals", "photo"],
    ["donations", "Donation history approvals", "donation"],
    ["certificates", "Certificates to issue", "certificate"],
    ["achievements", "Achievements to approve", "achievement"],
    ["rewards", "Sponsored prizes to review", "reward"],
  ];
  return <section className="dashboard-card recognition-admin-card">
    <div className="dashboard-card-title"><h2>Donor recognition review</h2><span className="dashboard-count">Admin approval required</span></div>
    <p className="panel-intro">Only approved donation history contributes to public achievements. Photos, certificates, and prizes remain private until reviewed.</p>
    {collections.map(([key, title, kind]) => <div className="recognition-admin-group" key={key}><h3>{title} <span>{queue?.[key]?.length || 0}</span></h3>{queue?.[key]?.length ? queue[key].map((item) => <div className="recognition-admin-row" key={item.id}>
      <div>{kind === "photo" && <RecognitionAdminPhoto id={item.id} />}<b>{item.donor.name}</b><small>{item.donor.email}{item.donor.bloodGroup ? ` · ${item.donor.bloodGroup}` : ""}{item.donatedAt ? ` · ${dateLabel(item.donatedAt)}` : ""}{item.certificateId ? ` · ${item.certificateId}` : ""}{item.prize ? ` · ${item.prize}` : ""}</small>{item.title && <small>{item.title}</small>}</div>
      <div className="moderation-actions"><button onClick={() => {
        let prizeValue;
        if (kind === "reward") prizeValue = window.prompt("Enter the confirmed sponsored prize to issue:", item.prize);
        if (kind === "reward" && !prizeValue) return;
        onReview(kind, item, kind === "reward" ? "issue" : kind === "certificate" ? "issue" : "approve", prizeValue);
      }}>{kind === "certificate" || kind === "reward" ? "Approve / issue" : "Approve"}</button><button onClick={() => onReview(kind, item, "reject")}>Reject</button></div>
    </div>) : <p className="benefit-disclaimer">Nothing waiting for review.</p>}</div>)}
    <div className="recognition-history-block"><h3>Add sponsored prize</h3><form className="recognition-prize-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!donorId || !prize.trim()) return;
      setBusy(true);
      try { await onAddPrize({ donorId, milestone, prize: prize.trim() }); setPrize(""); }
      finally { setBusy(false); }
    }}><label>Donor<select required value={donorId} onChange={(event) => setDonorId(event.target.value)}><option value="">Select a donor</option>{donors.map((donor) => <option value={donor.id} key={donor.id}>{donor.name} · {donor.email}</option>)}</select></label><label>Milestone<select value={milestone} onChange={(event) => setMilestone(event.target.value)}><option value="1">1 donation · Beginner Hero</option><option value="3">3 donations · Life Saver</option><option value="5">5 donations · Super Hero</option><option value="10">10 donations · Champion Donor</option></select></label><label>Sponsored prize<input value={prize} onChange={(event) => setPrize(event.target.value)} required maxLength={120} placeholder="Prize name or sponsor" /></label><button className="button button-primary" disabled={busy}>{busy ? "Adding…" : "Add for review"}</button></form></div>
    <div className="recognition-list-columns">
      <div className="recognition-history-block"><h3>Upcoming anniversaries (30 days)</h3>{anniversaryData?.upcoming?.length ? anniversaryData.upcoming.map((item, index) => <div className="recognition-document-row" key={`${item.donorId}-${index}`}><span><b>{item.donorName}</b><small>{dateLabel(item.nextAnniversary)} · donation {dateLabel(item.donatedAt)}</small></span></div>) : <p className="benefit-disclaimer">No upcoming donation anniversaries in the next 30 days.</p>}</div>
      <div className="recognition-history-block"><h3>Notification delivery status</h3>{anniversaryData?.notifications?.length ? anniversaryData.notifications.slice(0, 10).map((item) => <div className="recognition-document-row" key={item.id}><span><b>{item.donorName} · {item.status}</b><small>{dateLabel(item.scheduledAt)} · In-app {item.channels.inApp.status} · Email {item.channels.email.status} · WhatsApp {item.channels.whatsapp.status}</small></span></div>) : <p className="benefit-disclaimer">No anniversary deliveries recorded yet.</p>}</div>
    </div>
  </section>;
}

function DonationCertificate({ donation, donorName }) {
  const certificateRef = useRef(null);
  const [error, setError] = useState("");
  function downloadCertificate() {
    try {
      if (!certificateRef.current) throw new Error("Certificate is not ready to download.");
      const svg = new XMLSerializer().serializeToString(certificateRef.current);
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `lifeline-certificate-${donation.certificateNumber}.svg`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
    } catch (downloadError) {
      setError(downloadError.message);
    }
  }
  const certificateUrl = `${(import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, "")}/api/donations/certificates/${donation.id}`;
  return <article className="certificate-row">
    <div><Award size={18} /><span><b>{dateLabel(donation.donatedAt)} · {donation.hospitalName}</b><small>Verified certificate #{donation.certificateNumber}</small></span></div>
    <button className="button button-outline button-compact" onClick={downloadCertificate}>Download certificate</button>
    {error && <small className="inline-error">{error}</small>}
    <svg ref={certificateRef} xmlns="http://www.w3.org/2000/svg" width="1120" height="760" viewBox="0 0 1120 760" className="certificate-download-art" aria-hidden="true">
      <rect width="1120" height="760" rx="26" fill="#f8faf6" />
      <rect x="28" y="28" width="1064" height="704" rx="18" fill="none" stroke="#1c705a" strokeWidth="5" />
      <rect x="43" y="43" width="1034" height="674" rx="12" fill="none" stroke="#c9ded1" strokeWidth="2" />
      <text x="560" y="125" textAnchor="middle" fill="#1c705a" fontFamily="Arial,sans-serif" fontSize="27" fontWeight="700" letterSpacing="6">LIFELINE · EVERY SECOND MATTERS</text>
      <text x="560" y="235" textAnchor="middle" fill="#283d34" fontFamily="Georgia,serif" fontSize="58" fontWeight="700">Certificate of Appreciation</text>
      <text x="560" y="305" textAnchor="middle" fill="#74827a" fontFamily="Arial,sans-serif" fontSize="23">Presented to</text>
      <text x="560" y="390" textAnchor="middle" fill="#1c705a" fontFamily="Georgia,serif" fontSize="48" fontWeight="700">{donorName}</text>
      <text x="560" y="455" textAnchor="middle" fill="#59675f" fontFamily="Arial,sans-serif" fontSize="21">In recognition of a verified blood donation made on</text>
      <text x="560" y="505" textAnchor="middle" fill="#283d34" fontFamily="Arial,sans-serif" fontSize="25" fontWeight="700">{dateLabel(donation.donatedAt)}</text>
      <text x="560" y="560" textAnchor="middle" fill="#59675f" fontFamily="Arial,sans-serif" fontSize="19">Confirmed by {donation.hospitalName}</text>
      <text x="560" y="630" textAnchor="middle" fill="#74827a" fontFamily="Arial,sans-serif" fontSize="15">Certificate #{donation.certificateNumber} · Verification record: {donation.id}</text>
      <text x="560" y="680" textAnchor="middle" fill="#1c705a" fontFamily="Arial,sans-serif" fontSize="17" fontWeight="700">Thank you for helping your community.</text>
      <a href={certificateUrl}><text x="560" y="707" textAnchor="middle" fill="#74827a" fontFamily="Arial,sans-serif" fontSize="11">{certificateUrl}</text></a>
    </svg>
  </article>;
}

function DonationConfirmationsPanel({ donations, onConfirm, verified }) {
  return <section className="dashboard-card donation-confirmations-card">
    <div className="dashboard-card-title"><h2>Confirm completed donations</h2><span className="dashboard-count">{donations.length} awaiting confirmation</span></div>
    <p className="panel-intro">Only confirm a donation that took place at this facility. Confirmed donations award the donor a certificate, points, and (if eligible) three annual checkup vouchers.</p>
    {!verified ? <EmptyState compact icon={<ShieldCheck />} title="Facility verification required" text="A super admin must verify your account before you can confirm donations." /> : donations.length ? donations.map((donation) => <div className="donation-confirmation-row" key={donation.id}><span><b>{donation.donorName} · {donation.donorBloodGroup}</b><small>{donation.patientName} · {donation.bloodGroup} request · {donation.area}, {donation.city}</small></span><button className="button button-primary button-compact" onClick={() => onConfirm(donation)}>Confirm donation <Check size={14} /></button></div>) : <EmptyState compact icon={<HeartHandshake />} title="No donation offers to confirm" text="Offers appear only when the request identifies your facility and city." />}
  </section>;
}

function CheckupRedemptionPanel({ onRedeem }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const result = await onRedeem(code.trim().toUpperCase());
      setSuccess(`Checkup ${result.checkupNumber} redeemed for ${result.donorName}.`);
      setCode("");
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  return <section className="dashboard-card checkup-redemption-card"><div className="dashboard-card-title"><h2>Redeem donor checkup</h2><span className="dashboard-count">Partner facility</span></div><p className="panel-intro">Enter the donor's one-time code after providing the checkup. This action uses one of their three yearly vouchers.</p><form className="checkup-redemption-form" onSubmit={submit}><label>Voucher code<input value={code} onChange={(event) => setCode(event.target.value)} required minLength="16" maxLength="16" pattern="[A-Fa-f0-9]{16}" placeholder="16-character code" /></label><button className="button button-primary" disabled={saving}>{saving ? "Redeeming…" : "Redeem voucher"}</button></form>{error && <div className="inline-error">{error}</div>}{success && <div className="form-note"><Check size={15} />{success}</div>}</section>;
}

function HospitalBloodTransferPanel({ transfers, onUpdate, verified }) {
  const [updating, setUpdating] = useState("");

  async function update(transfer, status) {
    setUpdating(`${transfer.id}-${status}`);
    try { await onUpdate(transfer, status); }
    finally { setUpdating(""); }
  }

  return <section className="dashboard-card hospital-transfer-card">
    <div className="dashboard-card-title"><h2>Hospital blood transfers</h2><span className="dashboard-count">{(transfers?.incoming || []).filter((item) => item.status === "Pending").length} incoming requests</span></div>
    <p className="panel-intro">Request stock from another verified hospital and approve or reject requests sent to your facility.</p>
    {!verified && <div className="form-note"><ShieldCheck size={15} /> Facility verification is required before requesting or approving blood transfers.</div>}
    <div className="transfer-columns">
      <div><h3>Requests for my stock</h3>{transfers?.incoming?.length ? transfers.incoming.map((transfer) => <div className="transfer-request" key={transfer.id}><div><b>{transfer.bloodGroup} · {transfer.units} units</b><small>{transfer.facility?.name} · {transfer.facility?.area}, {transfer.facility?.city}</small>{transfer.facility?.phone && <small>Contact: <a href={`tel:${transfer.facility.phone}`}>{transfer.facility.phone}</a></small>}{transfer.note && <small>Note: {transfer.note}</small>}<small>Expires {dateLabel(transfer.expiresAt)} · {transfer.status}</small></div>{transfer.status === "Pending" && <div className="transfer-actions"><button className="button button-primary button-compact" disabled={updating !== ""} onClick={() => update(transfer, "Approved")}>Approve</button><button className="button button-outline button-compact" disabled={updating !== ""} onClick={() => update(transfer, "Rejected")}>Reject</button></div>}</div>) : <p className="small-disclaimer">No incoming transfer requests.</p>}</div>
      <div><h3>My stock requests</h3>{transfers?.outgoing?.length ? transfers.outgoing.map((transfer) => <div className="transfer-request" key={transfer.id}><div><b>{transfer.bloodGroup} · {transfer.units} units</b><small>{transfer.facility?.name} · {transfer.facility?.area}, {transfer.facility?.city}</small>{transfer.facility?.phone && <small>Contact: <a href={`tel:${transfer.facility.phone}`}>{transfer.facility.phone}</a></small>}{transfer.note && <small>Note: {transfer.note}</small>}<small>Expires {dateLabel(transfer.expiresAt)} · {transfer.status}</small></div>{transfer.status === "Pending" && <button className="button button-outline button-compact" disabled={updating !== ""} onClick={() => update(transfer, "Cancelled")}>Cancel</button>}</div>) : <p className="small-disclaimer">No outgoing transfer requests.</p>}</div>
    </div>
  </section>;
}

function FacilityContactPanel({ enabled, onSave }) {
  const [publicContactPhone, setPublicContactPhone] = useState(enabled);
  const [saving, setSaving] = useState(false);

  useEffect(() => setPublicContactPhone(enabled), [enabled]);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try { await onSave(publicContactPhone); }
    finally { setSaving(false); }
  }

  return <section className="dashboard-card">
    <div className="dashboard-card-title"><h2>Public facility contact</h2><span className="dashboard-count">Optional</span></div>
    <p className="panel-intro">Choose whether the facility phone provided during registration appears on your verified public blood-stock listings. This setting does not expose donor contact details.</p>
    <form className="facility-contact-form" onSubmit={submit}>
      <label className="check-label"><input type="checkbox" checked={publicContactPhone} onChange={(event) => setPublicContactPhone(event.target.checked)} /> Allow patients and donors to call this facility from stock listings</label>
      <button className="button button-outline button-compact" disabled={saving}>{saving ? "Saving…" : "Save contact setting"}</button>
    </form>
  </section>;
}

function HospitalInventoryPanel({ inventory, onSave, onDelete, verified }) {
  const [values, setValues] = useState({
    bloodGroup: "O+",
    units: "",
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({ ...values, units: Number(values.units), expiresAt: new Date(`${values.expiresAt}T23:59:59`).toISOString() });
      setValues((current) => ({ ...current, units: "" }));
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  return <section className="dashboard-card hospital-inventory-card">
    <div className="dashboard-card-title"><h2>Blood inventory</h2><span className="dashboard-count">{inventory.length} tracked batches</span></div>
    <p className="panel-intro">Record each stock batch with its expiry. Updating the same blood group and expiry replaces its unit count.</p>
    <form className="inventory-form" onSubmit={submit}>
      <label>Blood group<select disabled={!verified} value={values.bloodGroup} onChange={(event) => setValues((current) => ({ ...current, bloodGroup: event.target.value }))}>{groups.filter((group) => group !== "Any").map((group) => <option key={group}>{group}</option>)}</select></label>
      <label>Units<input disabled={!verified} type="number" min="0" max="100000" step="1" value={values.units} onChange={(event) => setValues((current) => ({ ...current, units: event.target.value }))} required /></label>
      <label>Expires on<input disabled={!verified} type="date" min={new Date().toISOString().slice(0, 10)} value={values.expiresAt} onChange={(event) => setValues((current) => ({ ...current, expiresAt: event.target.value }))} required /></label>
      <button className="button button-primary" disabled={saving || !verified}>{!verified ? "Verification required" : saving ? "Saving…" : "Update stock"}</button>
    </form>
    {error && <div className="inline-error">{error}</div>}
    {!verified && <div className="form-note"><ShieldCheck size={15} /> Stock management becomes available after facility verification.</div>}
    {inventory.length ? <div className="inventory-list">{inventory.map((entry) => {
      const expired = new Date(entry.expiresAt) <= new Date();
      return <div className={`inventory-item ${expired ? "inventory-expired" : ""}`} key={entry.id}>
        <span className="blood-pill">{entry.bloodGroup}</span><b>{entry.units} units</b>
        <span>Expires {dateLabel(entry.expiresAt)}</span>{expired && <span className="text-amber">Expired</span>}
        {!expired && verified && <button className="report-button" onClick={() => onDelete(entry)}>Remove</button>}
      </div>;
    })}</div> : <EmptyState compact icon={<Droplet />} title="No inventory batches yet" text="Add a batch above to start tracking stock and expiry." />}
  </section>;
}

function HospitalRequestCard({ request, isOwner, onStatus, onRespond }) {
  const [availableUnits, setAvailableUnits] = useState("0");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      await onRespond(request, { availableUnits: Number(availableUnits), message });
    } catch (err) { setError(err.message); }
    finally { setSending(false); }
  }

  return <div className="hospital-request-item">
    <div className="my-request"><div><b>{request.bloodGroup} · {request.hospital}</b><small>{isOwner && request.patientName ? `${request.patientName} · ` : ""}{request.area}, {request.city} · {request.urgency} · {dateLabel(request.neededBy)}</small></div><select aria-label="Update request status" value={request.status} disabled={["Fulfilled", "Cancelled"].includes(request.status)} onChange={(event) => onStatus(request, event.target.value)}>{(request.status === "Pending" ? ["Pending", "In Progress", "Fulfilled"] : ["In Progress", "Fulfilled"]).map((status) => <option key={status}>{status}</option>)}</select></div>
    {isOwner && request.responses?.length > 0 && <div className="response-list"><b>{request.responses.length} donor{request.responses.length === 1 ? "" : "s"} offered to help</b>{request.responses.map((response, index) => <span key={`${response.name}-${index}`}>{response.name} · <a href={`tel:${response.phone}`}>{response.phone}</a></span>)}</div>}
    <form className="hospital-response-form" onSubmit={submit}>
      <label>Available units<input type="number" min="0" max="100000" step="1" value={availableUnits} onChange={(event) => setAvailableUnits(event.target.value)} required /></label>
      <label>Message<input value={message} onChange={(event) => setMessage(event.target.value)} maxLength="300" placeholder="Optional coordination details" /></label>
      <button className="button button-outline button-compact" disabled={sending}>{sending ? "Sending…" : "Respond to patient"}</button>
    </form>
    {error && <div className="inline-error">{error}</div>}
  </div>;
}

function AdminSummary({ stats }) {
  if (!stats) return <section className="dashboard-card">Loading platform analytics…</section>;
  const values = [
    ["Patients", stats.patients],
    ["Donors", stats.donors],
    ["Hospitals / blood banks", stats.hospitals],
    ["Awaiting verification", stats.pendingVerification],
    ["Active requests", stats.activeRequests],
    ["Account reports", stats.pendingReports],
  ];
  return <section className="dashboard-card admin-summary"><div className="dashboard-card-title"><h2>Platform overview</h2><span className="dashboard-count">Live totals</span></div><div className="admin-stats-grid">{values.map(([label, value]) => <div className="admin-stat" key={label}><b>{Number(value).toLocaleString()}</b><span>{label}</span></div>)}</div></section>;
}

function AccountReportsPanel({ reports, onAction }) {
  return <section className="dashboard-card"><div className="dashboard-card-title"><h2>Reported accounts</h2><span className="dashboard-count">{reports.length} pending</span></div>{reports.length ? reports.map((report) => <div className="moderation-item" key={report.id}><div><b>{report.target.name} · {report.target.role}</b><small>Reported by {report.reporter.name} · {report.reporter.email}</small><p>“{report.reason}”</p></div><div className="moderation-actions"><button onClick={() => onAction(report, "resolve")}>Resolve</button><button onClick={() => onAction(report, "dismiss")}>Dismiss</button><button onClick={() => onAction(report, "suspend")}>Suspend</button></div></div>) : <EmptyState compact icon={<ShieldCheck />} title="No account reports" text="Reported accounts will appear here for review." />}</section>;
}

function ManagedAccountsPanel({ users, onAction, onLoadMore, hasMore }) {
  return <section className="dashboard-card managed-accounts"><div className="dashboard-card-title"><h2>Manage accounts</h2><span className="dashboard-count">{users.length} loaded</span></div><p className="panel-intro">Only designate a verified facility as a checkup partner after confirming it will honor the free donor benefit.</p><div className="admin-user-list">{users.map((account) => <div className="admin-user-row" key={account.id}><div><b>{account.name}</b><small>{account.email} · {account.role}{account.city ? ` · ${account.city}` : ""}</small><small>{account.role === "donor" || account.role === "hospital" ? account.isVerified ? "Verified" : "Verification pending" : "Platform account"} · {account.isActive ? "Active" : "Suspended"}{account.role === "hospital" && account.checkupPartner ? " · Checkup partner" : ""}</small></div>{account.role !== "superAdmin" && <div className="moderation-actions">{["donor", "hospital"].includes(account.role) && !account.isVerified && <button onClick={() => onAction(account, "verify")}>Verify</button>}{account.role === "hospital" && account.isVerified && <button onClick={() => onAction(account, account.checkupPartner ? "disableCheckups" : "enableCheckups")}>{account.checkupPartner ? "Remove partner" : "Enable checkups"}</button>}{account.isActive ? <button onClick={() => onAction(account, "suspend")}>Suspend</button> : <button onClick={() => onAction(account, "activate")}>Activate</button>}</div>}</div>)}</div>{hasMore && <button className="button button-outline button-compact load-more-accounts" onClick={onLoadMore}>Load more accounts <ArrowDown size={14} /></button>}</section>;
}

function DonorManagementPanel({ onSave, onAction }) {
  const [donors, setDonors] = useState([]);
  const [filters, setFilters] = useState({ search: "", bloodGroup: "Any", status: "all" });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [selectedDonor, setSelectedDonor] = useState(null);

  const loadDonors = useCallback(async (activeFilters, requestedPage = 1, append = false) => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ ...activeFilters, page: String(requestedPage) });
      const response = await api(`/admin/donors?${query}`);
      setDonors((current) => append ? [...current, ...response.donors] : response.donors);
      setPage(response.page);
      setTotal(response.total);
      setHasMore(response.hasMore);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadDonors(appliedFilters); }, [appliedFilters, loadDonors]);

  function submit(event) {
    event.preventDefault();
    setAppliedFilters({ ...filters });
  }

  async function saveDonor(values) {
    setBusyId(selectedDonor.id);
    setError("");
    try {
      const updated = await onSave(selectedDonor, values);
      setDonors((current) => current.map((donor) => donor.id === updated.id ? updated : donor));
      setSelectedDonor(null);
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setBusyId("");
    }
  }

  async function applyAction(donor, action) {
    setBusyId(donor.id);
    setError("");
    try {
      if (await onAction(donor, action)) await loadDonors(appliedFilters, page);
    } finally {
      setBusyId("");
    }
  }

  return <>
    <section className="dashboard-card donor-management">
      <div className="dashboard-card-title"><h2>Donor management</h2><span className="dashboard-count">{total.toLocaleString()} donor accounts</span></div>
      <p className="panel-intro">Review donor records, update profile and availability details, and manage verification or account access. Private contact details are visible only to super admins.</p>
      <form className="donor-admin-filters" onSubmit={submit}>
        <label>Search donors<input value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="Name, email, phone, city, or area" /></label>
        <label>Blood group<select value={filters.bloodGroup} onChange={(event) => setFilters((current) => ({ ...current, bloodGroup: event.target.value }))}>{groups.map((group) => <option key={group}>{group}</option>)}</select></label>
        <label>Account status<select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}><option value="all">All donors</option><option value="available">Available</option><option value="unavailable">Unavailable</option><option value="pending">Awaiting verification</option><option value="verified">Verified</option><option value="suspended">Suspended</option></select></label>
        <button className="button button-primary button-compact" disabled={loading}><Search size={15} /> Search</button>
      </form>
      {error && <div className="inline-error donor-admin-error">{error}</div>}
      {loading && !donors.length ? <p className="donor-admin-loading">Loading donor records…</p> : donors.length ? <div className="donor-admin-list">{donors.map((donor) => <article className="donor-admin-row" key={donor.id}>
        <div className="donor-admin-details">
          <div className="donor-admin-name"><b>{donor.name}</b><span className="blood-pill">{donor.bloodGroup}</span></div>
          <small>{donor.email} · {donor.phone}</small>
          <small>{donor.age} years · {donor.area}, {donor.city} · Last donated {dateLabel(donor.lastDonationAt)}</small>
          <div className="donor-admin-status"><span className={donor.isVerified ? "text-green" : "text-amber"}>{donor.isVerified ? "Verified" : "Verification pending"}</span><span>{donor.isActive ? "Account active" : "Suspended"}</span><span>{donor.isAvailable ? "Available" : "Unavailable"}</span></div>
        </div>
        <div className="moderation-actions donor-admin-actions">
          <button disabled={busyId === donor.id} onClick={() => setSelectedDonor(donor)}>Edit details</button>
          {!donor.isVerified && <button disabled={busyId === donor.id} onClick={() => applyAction(donor, "verify")}>Verify</button>}
          <button disabled={busyId === donor.id} onClick={() => applyAction(donor, donor.isActive ? "suspend" : "activate")}>{donor.isActive ? "Suspend" : "Reactivate"}</button>
        </div>
      </article>)}</div> : !loading && <EmptyState compact icon={<Users />} title="No donor accounts found" text="Try a different search, blood group, or account status." />}
      {hasMore && <button className="button button-outline button-compact load-more-accounts" disabled={loading} onClick={() => loadDonors(appliedFilters, page + 1, true)}>{loading ? "Loading…" : "Load more donors"} <ArrowDown size={14} /></button>}
    </section>
    {selectedDonor && <AdminDonorEditor donor={selectedDonor} onClose={() => setSelectedDonor(null)} onSave={saveDonor} saving={busyId === selectedDonor.id} />}
  </>;
}

function AdminDonorEditor({ donor, onClose, onSave, saving }) {
  const [values, setValues] = useState({
    name: donor.name,
    phone: donor.phone || "",
    age: String(donor.age || ""),
    bloodGroup: donor.bloodGroup,
    city: donor.city || "",
    area: donor.area || "",
    lastDonationAt: donor.lastDonationAt ? new Date(donor.lastDonationAt).toISOString().slice(0, 10) : "",
    isAvailable: donor.isAvailable,
  });
  const [error, setError] = useState("");

  function change(event) {
    const { name, value, type, checked } = event.target;
    setValues((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    try {
      await onSave({
        ...values,
        age: Number(values.age),
        lastDonationAt: values.lastDonationAt ? new Date(`${values.lastDonationAt}T00:00:00`).toISOString() : "",
      });
    } catch (err) {
      setError(err.message);
    }
  }

  return <Modal title="Edit donor details" intro={`${donor.email} · verification and account status are managed separately.`} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <div className="profile-private-callout"><ShieldCheck size={17} /><span>These private donor details are visible only in the super-admin portal. Ask the donor to confirm corrections where possible.</span></div>
      <label>Full name<input name="name" value={values.name} onChange={change} minLength="2" maxLength="80" required /></label>
      <div className="form-row"><label>Age<input name="age" type="number" min="1" max="120" step="1" value={values.age} onChange={change} required /></label><label>Blood group<select name="bloodGroup" value={values.bloodGroup} onChange={change}>{groups.filter((group) => group !== "Any").map((group) => <option key={group}>{group}</option>)}</select></label></div>
      <label>Phone<input name="phone" type="tel" value={values.phone} onChange={change} minLength="7" maxLength="30" required /></label>
      <div className="form-row"><label>City<input name="city" value={values.city} onChange={change} maxLength="80" required /></label><label>Area<input name="area" value={values.area} onChange={change} maxLength="80" required /></label></div>
      <label>Last donated <span className="optional">(leave blank if never donated)</span><input name="lastDonationAt" type="date" value={values.lastDonationAt} onChange={change} max={new Date().toISOString().slice(0, 10)} /></label>
      <label className="check-label availability-check"><input name="isAvailable" type="checkbox" checked={values.isAvailable} onChange={change} /> Donor is currently available to be contacted</label>
      {error && <div className="inline-error">{error}</div>}
      <button className="button button-primary form-submit" disabled={saving}>{saving ? "Saving…" : "Save donor details"} <Check size={16} /></button>
    </form>
  </Modal>;
}

function ProfileModal({ profile, onClose, onSave }) {
  const [values, setValues] = useState({
    phone: profile.phone || "", age: profile.age || "", city: profile.city || "", area: profile.area || "",
    bloodGroup: profile.bloodGroup, lastDonationAt: profile.lastDonationAt ? new Date(profile.lastDonationAt).toISOString().slice(0,10) : "",
    isAvailable: profile.isAvailable, mapConsent: profile.mapConsent,
    latitude: profile.latitude ?? "", longitude: profile.longitude ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  function change(event) {
    const { name, value, type, checked } = event.target;
    setValues((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
  }
  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({ ...values, age: Number(values.age), lastDonationAt: values.lastDonationAt ? new Date(`${values.lastDonationAt}T00:00:00`).toISOString() : "", latitude: values.latitude === "" ? undefined : Number(values.latitude), longitude: values.longitude === "" ? undefined : Number(values.longitude) });
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  return <Modal title="Your donor profile" onClose={onClose} intro="You choose how and when you're available to help.">
    <form className="form-stack" onSubmit={submit}>
      <div className="profile-private-callout"><ShieldCheck size={17} /><span>Your phone and email stay private and aren't shown in public search.</span></div>
      <label>Age<input name="age" type="number" min="1" max="120" step="1" required value={values.age} onChange={change} /></label>
      <div className="form-row"><label>Blood group<select name="bloodGroup" value={values.bloodGroup} onChange={change}>{groups.filter((g) => g !== "Any").map((g) => <option key={g}>{g}</option>)}</select></label><label>Phone<input name="phone" type="tel" required value={values.phone} onChange={change} /></label></div>
      <div className="form-row"><label>City<input name="city" required value={values.city} onChange={change} /></label><label>Area<input name="area" required value={values.area} onChange={change} /></label></div>
      <label>Last donated <span className="optional">(leave blank if never donated)</span><input name="lastDonationAt" type="date" max={new Date().toISOString().slice(0,10)} value={values.lastDonationAt} onChange={change} /></label>
      <div className="location-entry"><div><b>Approximate map pin</b><small>Your exact coordinates remain private. Map visibility is always optional.</small></div><div className="form-row"><label>Latitude<input name="latitude" type="number" min="-90" max="90" step="any" value={values.latitude} onChange={change} /></label><label>Longitude<input name="longitude" type="number" min="-180" max="180" step="any" value={values.longitude} onChange={change} /></label></div><label className="check-label"><input name="mapConsent" type="checkbox" checked={values.mapConsent} onChange={change} /> Show approximate location on map</label></div>
      <label className="check-label availability-check"><input name="isAvailable" type="checkbox" checked={values.isAvailable} onChange={change} /> I'm currently available to be contacted about donations</label>
      {error && <div className="inline-error">{error}</div>}
      <button className="button button-primary form-submit" disabled={saving}>{saving ? "Saving…" : "Save profile"} <Check size={16} /></button>
    </form>
  </Modal>;
}

function EmptyState({ icon, title, text, compact = false }) {
  return <div className={`empty-state ${compact ? "empty-compact" : ""}`}><span className="empty-icon">{icon}</span><h3>{title}</h3><p>{text}</p></div>;
}

function FeatureGuideCard({ icon: Icon, title, text }) {
  return <article className="platform-feature-card"><span><Icon size={18} /></span><div><h4>{title}</h4><p>{text}</p></div></article>;
}

function Modal({ title, intro, onClose, children }) {
  useEffect(() => {
    function onKey(event) { if (event.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-heading"><div className="modal-heading"><div><div className="eyebrow">LIFELINE COMMUNITY</div><h2 id="modal-heading">{title}</h2><p>{intro}</p></div><button className="modal-close" aria-label="Close" onClick={onClose}><X size={19} /></button></div><div className="modal-content">{children}</div></div></div>;
}

export default App;
